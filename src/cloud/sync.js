/*
 * ซิงก์ข้อมูลระหว่าง IndexedDB ในเครื่อง กับตาราง records บน Supabase
 *
 * - ขาขึ้น (push): อ่านคิว outbox → ส่งค่าล่าสุดของแถวนั้นขึ้นไป (upsert) → ลบออกจากคิว
 * - ขาลง (pull): ดึงแถวที่ updated_at ใหม่กว่าจุดที่เคยดึง (ย้อนเผื่อ 2 นาที) → บันทึกลงเครื่อง
 *   แถวที่ยังรอส่งอยู่ในเครื่องจะไม่ถูกทับ (ของในเครื่องชนะ แล้วค่อยส่งขึ้นไป)
 * - สต็อก/แต้มคำนวณใหม่จากผลรวมความเคลื่อนไหว จึงไม่เพี้ยนเมื่อหลายเครื่องขายพร้อมกัน
 * - เครื่องอื่นแก้ข้อมูล → Realtime แจ้ง → ดึงทันที (และดึงซ้ำทุก 30 วินาทีเผื่อหลุด)
 */
import { useSyncExternalStore } from 'react'
import {
  db, ALL_TABLES, enqueue, onLocalChange, rebalanceLocal, recompute, remoteTransaction,
} from '../db/db'
import { DEFAULT_SETTINGS, DEVICE_ONLY_SETTINGS, getSettings, onSettingsWrite, setSettings, sharedSettings } from '../hooks/useSettings'
import { setCurrentStaff } from '../hooks/useStaff'
import { DEVICE_SHIFT, initIds } from './ids'
import { getCloud, isCloud, resetCloud, setCloud } from './state'
import { normShopCode, sb, shopEmail } from './supabase'

const OVERLAP_MS = 2 * 60 * 1000
const PAGE = 1000
const MAX_BATCH_BYTES = 1_000_000
const UNIQUE_FIELDS = { products: ['barcode'], customers: ['phone'] }

// ---------------------------------------------------------------------------
// สถานะ (ให้หน้าจอแสดง)
// ---------------------------------------------------------------------------
let status = { state: 'idle', pending: 0, lastSyncAt: null, error: null }
const statusListeners = new Set()
const setStatus = (patch) => {
  status = { ...status, ...patch }
  statusListeners.forEach((l) => l())
}
const subscribeStatus = (cb) => (statusListeners.add(cb), () => statusListeners.delete(cb))
export const useSyncStatus = () => useSyncExternalStore(subscribeStatus, () => status)

const refreshPending = async () => setStatus({ pending: await db.outbox.count() })

// ---------------------------------------------------------------------------
// แปลงรูป (Blob) ↔ ข้อความ เพื่อเก็บใน jsonb
// ---------------------------------------------------------------------------
const blobToDataUrl = (blob) =>
  new Promise((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result)
    r.onerror = rej
    r.readAsDataURL(blob)
  })

function dataUrlToBlob(url) {
  const [head, b64] = url.split(',')
  const type = head.match(/data:([^;]+)/)?.[1] || 'application/octet-stream'
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type })
}

async function encode(rec) {
  const out = { ...rec }
  for (const [k, v] of Object.entries(out)) {
    if (v instanceof Blob) out[k] = { __blob: await blobToDataUrl(v) }
    else if (v === undefined) delete out[k]
  }
  return out
}

function decode(data) {
  const out = { ...data }
  for (const [k, v] of Object.entries(out)) {
    if (v && typeof v === 'object' && typeof v.__blob === 'string') out[k] = dataUrlToBlob(v.__blob)
  }
  return out
}

// ---------------------------------------------------------------------------
// ขาขึ้น
// ---------------------------------------------------------------------------
async function push(client) {
  const device_no = getCloud().deviceNo ?? 0
  for (;;) {
    const entries = await db.outbox.limit(300).toArray()
    if (!entries.length) return
    const rows = []
    const sent = []
    let bytes = 0
    for (const e of entries) {
      let row
      if (e.tbl === 'settings') {
        row = { tbl: 'settings', id: 1, data: sharedSettings(), deleted: false, device_no }
      } else {
        const rec = await db.table(e.tbl).get(e.id)
        row = { tbl: e.tbl, id: e.id, data: rec ? await encode(rec) : null, deleted: !rec, device_no }
      }
      const size = JSON.stringify(row).length
      if (rows.length && bytes + size > MAX_BATCH_BYTES) break
      rows.push(row)
      sent.push(e)
      bytes += size
    }
    const { error } = await client.from('records').upsert(rows, { onConflict: 'shop_id,tbl,id' })
    if (error) throw error
    // ลบออกจากคิว เฉพาะรายการที่ไม่ได้ถูกแก้ซ้ำระหว่างส่ง
    await db.transaction('rw', db.outbox, async () => {
      for (const e of sent) {
        const cur = await db.outbox.get(e.key)
        if (cur && cur.seq === e.seq) await db.outbox.delete(e.key)
      }
    })
    await refreshPending()
  }
}

// ---------------------------------------------------------------------------
// ขาลง
// ---------------------------------------------------------------------------
const applied = new Map() // "ตาราง:id" → updated_at ที่บันทึกลงเครื่องแล้ว (กันเขียนซ้ำตอนดึงช่วงที่ซ้อนกัน)

async function safeBulkPut(tbl, rows) {
  try {
    await db.table(tbl).bulkPut(rows)
  } catch (err) {
    if (err?.name !== 'BulkError') throw err
    // ค่าที่ต้องไม่ซ้ำ (เช่นบาร์โค้ด) ชนกับของในเครื่อง → เก็บแถวไว้แต่ตัดค่านั้นออก
    for (const pos of Object.keys(err.failuresByPos || {})) {
      const r = { ...rows[pos] }
      for (const f of UNIQUE_FIELDS[tbl] || []) delete r[f]
      await db.table(tbl).put(r)
    }
  }
}

async function applyRows(rows, affected) {
  const decoded = rows
    .filter((r) => applied.get(`${r.tbl}:${r.id}`) !== r.updated_at)
    .map((r) => ({ ...r, data: r.data && !r.deleted ? decode(r.data) : null }))
  if (!decoded.length) return
  let settingsRow = null
  await remoteTransaction(ALL_TABLES, async () => {
    const pending = new Set(await db.outbox.toCollection().primaryKeys())
    const byTbl = new Map()
    for (const r of decoded) {
      const key = `${r.tbl}:${r.id}`
      if (pending.has(key)) continue
      if (r.tbl === 'settings') {
        settingsRow = r
        continue
      }
      if (!ALL_TABLES.includes(r.tbl)) continue
      if (!byTbl.has(r.tbl)) byTbl.set(r.tbl, { puts: [], dels: [] })
      const b = byTbl.get(r.tbl)
      if (r.deleted) b.dels.push(r.id)
      else b.puts.push({ ...r.data, id: r.id })
    }
    for (const [tbl, { puts, dels }] of byTbl) {
      if (dels.length) await db.table(tbl).bulkDelete(dels)
      if (puts.length) await safeBulkPut(tbl, puts)
      if (tbl === 'products') puts.forEach((p) => affected.products.add(p.id))
      if (tbl === 'stockMovements') puts.forEach((m) => affected.products.add(m.productId))
      if (tbl === 'customers') puts.forEach((c) => affected.customers.add(c.id))
      if (tbl === 'pointTx') puts.forEach((t) => affected.customers.add(t.customerId))
    }
  })
  for (const r of decoded) applied.set(`${r.tbl}:${r.id}`, r.updated_at)
  if (settingsRow?.data) {
    const patch = { ...settingsRow.data }
    for (const k of DEVICE_ONLY_SETTINGS) delete patch[k]
    setSettings(patch, { remote: true })
  }
}

async function pull(client) {
  const cursor = getCloud().cursor
  const since = cursor ? new Date(Date.parse(cursor) - OVERLAP_MS).toISOString() : null
  const affected = { products: new Set(), customers: new Set() }
  let from = 0
  let last = cursor
  for (;;) {
    let q = client
      .from('records')
      .select('tbl,id,data,deleted,updated_at')
      .order('updated_at')
      .order('tbl')
      .order('id')
      .range(from, from + PAGE - 1)
    if (since) q = q.gte('updated_at', since)
    const { data, error } = await q
    if (error) throw error
    if (data.length) {
      await applyRows(data, affected)
      last = data[data.length - 1].updated_at
    }
    from += data.length
    if (data.length < PAGE) break
  }
  if (affected.products.size || affected.customers.size) {
    await remoteTransaction(['products', 'stockMovements', 'customers', 'pointTx'], () =>
      recompute([...affected.products], [...affected.customers]),
    )
  }
  if (last && last !== cursor) setCloud({ cursor: last })
}

// ---------------------------------------------------------------------------
// เครื่องถูกถอดออกจากร้านหรือยัง
// ---------------------------------------------------------------------------
let lastSeenAt = 0
async function checkDevice(client) {
  const { deviceNo } = getCloud()
  const { data, error } = await client.from('devices').select('revoked').eq('device_no', deviceNo).maybeSingle()
  if (error) throw error
  if (!data || data.revoked) {
    await wipeAndReset('เครื่องนี้ถูกถอดออกจากร้านแล้ว')
    return false
  }
  if (Date.now() - lastSeenAt > 5 * 60 * 1000) {
    lastSeenAt = Date.now()
    await client.from('devices').update({ last_seen: new Date().toISOString() }).eq('device_no', deviceNo)
  }
  return true
}

// ---------------------------------------------------------------------------
// วงรอบซิงก์
// ---------------------------------------------------------------------------
let timer = null
let running = false
let again = false
let started = false
let cleanups = []

const isAuthError = (e) =>
  e?.status === 401 || e?.code === 'PGRST301' || e?.code === 'PGRST303' || /JWT|token/i.test(e?.message || '')

export function syncNow(delay = 0) {
  if (!isCloud()) return
  clearTimeout(timer)
  timer = setTimeout(cycle, delay)
}

async function cycle() {
  if (!isCloud() || status.state === 'auth') return
  if (running) {
    again = true
    return
  }
  running = true
  if (!navigator.onLine) {
    setStatus({ state: 'offline' })
    running = false
    return refreshPending()
  }
  setStatus({ state: 'syncing' })
  try {
    const client = await sb()
    const { data } = await client.auth.getSession()
    if (!data.session) {
      setStatus({ state: 'auth' })
      return
    }
    if (!(await checkDevice(client))) return
    await push(client)
    await pull(client)
    setStatus({ state: 'idle', lastSyncAt: Date.now(), error: null })
  } catch (err) {
    console.warn('sync', err)
    if (isAuthError(err)) {
      const client = await sb()
      const { error } = await client.auth.refreshSession()
      setStatus(error ? { state: 'auth', error: null } : { state: 'idle' })
      if (!error) again = true
    } else {
      setStatus({ state: navigator.onLine ? 'error' : 'offline', error: err?.message || String(err) })
    }
  } finally {
    running = false
    await refreshPending()
    if (again) {
      again = false
      syncNow(300)
    }
  }
}

/** เริ่มซิงก์อัตโนมัติ (เรียกครั้งเดียวตอนเปิดแอปในโหมดคลาวด์ หรือหลังสร้าง/เข้าร่วมร้าน) */
export async function startSync() {
  if (started || !isCloud()) return
  started = true
  const client = await sb()

  const onFocus = () => document.visibilityState === 'visible' && syncNow(0)
  const onOnline = () => syncNow(0)
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOnline)
  document.addEventListener('visibilitychange', onFocus)
  const interval = setInterval(() => syncNow(0), 30_000)
  const offLocal = onLocalChange(() => {
    refreshPending()
    syncNow(800)
  })
  const offSettings = onSettingsWrite((patch) => {
    if (Object.keys(patch).some((k) => !DEVICE_ONLY_SETTINGS.includes(k))) enqueue('settings', 1)
  })
  const { data: authSub } = client.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT' && isCloud()) setStatus({ state: 'auth' })
  })
  const channel = client
    .channel(`records-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'records' }, () => syncNow(400))
    .subscribe()

  cleanups = [
    () => window.removeEventListener('online', onOnline),
    () => window.removeEventListener('offline', onOnline),
    () => document.removeEventListener('visibilitychange', onFocus),
    () => clearInterval(interval),
    offLocal,
    offSettings,
    () => authSub.subscription.unsubscribe(),
    () => client.removeChannel(channel),
  ]
  syncNow(0)
}

function stopSync() {
  cleanups.forEach((f) => f())
  cleanups = []
  started = false
  clearTimeout(timer)
  applied.clear()
}

// ---------------------------------------------------------------------------
// สร้างร้าน / เข้าร่วมร้าน / ออกจากร้าน
// ---------------------------------------------------------------------------
const friendly = (err) => {
  const m = err?.message || String(err)
  if (/already registered|already exists/i.test(m)) return new Error('รหัสร้านนี้มีคนใช้แล้ว ลองรหัสอื่น')
  if (/invalid login credentials/i.test(m)) return new Error('รหัสร้านหรือรหัสผ่านไม่ถูกต้อง')
  if (/password should be|weak/i.test(m)) return new Error('รหัสผ่านสั้นหรือง่ายเกินไป (อย่างน้อย 6 ตัวอักษร)')
  if (/email not confirmed/i.test(m)) return new Error('เซิร์ฟเวอร์ยังเปิด "Confirm email" อยู่ ต้องปิดก่อน')
  if (/too many devices/i.test(m)) return new Error('ร้านนี้มีเครื่องเต็มจำนวนแล้ว')
  if (/failed to fetch|network/i.test(m)) return new Error('เชื่อมต่ออินเทอร์เน็ตไม่ได้')
  return err instanceof Error ? err : new Error(m)
}

/** เลขช่วง id สูงสุดที่มีอยู่ในเครื่อง (กันชนกับข้อมูลเก่าที่อาจมาจากร้านอื่น) */
async function maxDeviceRangeInData() {
  let max = 0
  for (const t of ALL_TABLES) {
    const last = await db.table(t).orderBy(':id').last()
    if (last?.id) max = Math.max(max, Math.floor(last.id / DEVICE_SHIFT))
  }
  return max
}

/** ใส่ทุกแถวในเครื่องลงคิว เพื่อส่งขึ้นคลาวด์ทั้งหมด */
export async function enqueueAll() {
  const entries = []
  for (const t of ALL_TABLES) {
    const keys = await db.table(t).toCollection().primaryKeys()
    for (const id of keys) entries.push({ key: `${t}:${id}`, tbl: t, id, seq: 'init' })
  }
  entries.push({ key: 'settings:1', tbl: 'settings', id: 1, seq: 'init' })
  await db.outbox.bulkPut(entries)
  syncNow(0)
}

/** สร้างร้านใหม่บนคลาวด์ โดยใช้ข้อมูลในเครื่องนี้เป็นข้อมูลตั้งต้น */
export async function createShop({ code, password, deviceName }) {
  code = normShopCode(code)
  const client = await sb()
  try {
    const { data, error } = await client.auth.signUp({ email: shopEmail(code), password })
    if (error) throw error
    if (!data.session) throw new Error('email not confirmed')
    const myNo = Math.max(getCloud().deviceNo || 0, await maxDeviceRangeInData())
    const { data: no, error: e2 } = await client.rpc('register_device', { p_name: deviceName, p_device_no: myNo })
    if (e2) throw e2

    await rebalanceLocal()
    setCloud({ mode: 'cloud', shopCode: code, deviceNo: no, deviceName, cursor: null, notice: undefined })
    await initIds(db, ALL_TABLES)
    await enqueueAll()
    setStatus({ state: 'idle' })
    await startSync()
  } catch (err) {
    throw friendly(err)
  }
}

/** เข้าร่วมร้านที่มีอยู่แล้ว: ข้อมูลในเครื่องนี้จะถูกแทนด้วยข้อมูลของร้าน */
export async function joinShop({ code, password, deviceName }, onProgress = () => {}) {
  code = normShopCode(code)
  const client = await sb()
  try {
    onProgress('กำลังตรวจรหัสร้าน…')
    const { error } = await client.auth.signInWithPassword({ email: shopEmail(code), password })
    if (error) throw error
    const { data: no, error: e2 } = await client.rpc('register_device', { p_name: deviceName })
    if (e2) throw e2

    onProgress('กำลังโหลดข้อมูลร้าน…')
    await clearLocalData()
    setCurrentStaff(null)
    setCloud({ mode: 'cloud', shopCode: code, deviceNo: no, deviceName, cursor: null, notice: undefined })
    await initIds(db, ALL_TABLES)
    await pull(client)
    await initIds(db, ALL_TABLES)
    setStatus({ state: 'idle', lastSyncAt: Date.now(), error: null })
    await startSync()
  } catch (err) {
    throw friendly(err)
  }
}

/** ใส่รหัสผ่านร้านใหม่ (เมื่อเจ้าของเปลี่ยนรหัสผ่าน หรือหมดอายุการล็อกอิน) */
export async function relogin(password) {
  const client = await sb()
  const { error } = await client.auth.signInWithPassword({ email: shopEmail(getCloud().shopCode), password })
  if (error) throw friendly(error)
  setStatus({ state: 'idle', error: null })
  await startSync()
  syncNow(0)
}

async function clearLocalData() {
  await remoteTransaction(ALL_TABLES, async () => {
    for (const t of ALL_TABLES) await db.table(t).clear()
    await db.outbox.clear()
  })
  const keep = {}
  for (const k of DEVICE_ONLY_SETTINGS) keep[k] = getSettings()[k]
  setSettings({ ...DEFAULT_SETTINGS, ...keep }, { remote: true })
}

async function wipeAndReset(reason) {
  stopSync()
  try {
    const client = await sb()
    await client.auth.signOut({ scope: 'local' })
  } catch {
    /* ออฟไลน์ก็ล้างในเครื่องได้ */
  }
  await clearLocalData()
  setCurrentStaff(null)
  resetCloud({ notice: reason })
  setStatus({ state: 'idle', pending: 0, error: null })
}

/**
 * ออกจากร้าน
 * keepData = true → เก็บข้อมูลไว้ใช้แบบเครื่องเดียวต่อ
 * keepData = false → ลบข้อมูลร้านออกจากเครื่องนี้
 */
export async function leaveShop({ keepData }) {
  const { deviceNo } = getCloud()
  if (!keepData) return wipeAndReset(null)
  stopSync()
  try {
    const client = await sb()
    await client.from('devices').update({ revoked: true }).eq('device_no', deviceNo)
    await client.auth.signOut({ scope: 'local' })
  } catch {
    /* ไม่เป็นไร */
  }
  await db.outbox.clear()
  resetCloud({ mode: 'local', deviceNo })
  setStatus({ state: 'idle', pending: 0, error: null })
}

// ---------------------------------------------------------------------------
// จัดการเครื่อง / รหัสผ่านร้าน
// ---------------------------------------------------------------------------
export async function listDevices() {
  const client = await sb()
  const { data, error } = await client.from('devices').select('*').order('device_no')
  if (error) throw friendly(error)
  return data
}

export async function renameDevice(deviceNo, name) {
  const client = await sb()
  const { error } = await client.from('devices').update({ name }).eq('device_no', deviceNo)
  if (error) throw friendly(error)
  if (deviceNo === getCloud().deviceNo) setCloud({ deviceName: name })
}

export async function revokeDevice(deviceNo) {
  const client = await sb()
  const { error } = await client.from('devices').update({ revoked: true }).eq('device_no', deviceNo)
  if (error) throw friendly(error)
}

/** เปลี่ยนรหัสผ่านร้าน แล้วให้เครื่องอื่นทั้งหมดต้องใส่รหัสใหม่ */
export async function changeShopPassword(password) {
  const client = await sb()
  const { error } = await client.auth.updateUser({ password })
  if (error) throw friendly(error)
  await client.auth.signOut({ scope: 'others' })
}

