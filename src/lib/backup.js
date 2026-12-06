import { db } from '../db/db'
import { getSettings, setSettings } from '../hooks/useSettings'

const TABLES = ['categories', 'products', 'orders', 'orderItems', 'stockMovements']

const blobToDataUrl = (blob) =>
  new Promise((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result)
    r.onerror = rej
    r.readAsDataURL(blob)
  })

const dataUrlToBlob = async (url) => (await fetch(url)).blob()

/** ส่งออกทุกตาราง + ค่าตั้งค่า เป็นไฟล์ JSON ให้ผู้ใช้ดาวน์โหลด */
export async function exportBackup() {
  const data = {}
  for (const t of TABLES) data[t] = await db.table(t).toArray()
  // รูปสินค้าเป็น Blob ต้องแปลงเป็น data URL ก่อนใส่ JSON
  for (const p of data.products) if (p.image instanceof Blob) p.image = await blobToDataUrl(p.image)

  const payload = { app: 'pos-pwa', version: 1, exportedAt: Date.now(), settings: getSettings(), data }
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' })
  const a = document.createElement('a')
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
  a.href = URL.createObjectURL(blob)
  a.download = `pos-backup-${stamp}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  setSettings({ lastBackupAt: Date.now() })
}

/** กู้คืนจากไฟล์: ล้างข้อมูลเดิมทั้งหมดแล้วแทนที่ */
export async function importBackup(file) {
  const payload = JSON.parse(await file.text())
  if (payload.app !== 'pos-pwa' || !payload.data) throw new Error('ไฟล์นี้ไม่ใช่ไฟล์สำรองของแอปนี้')
  for (const p of payload.data.products || []) {
    if (typeof p.image === 'string') p.image = await dataUrlToBlob(p.image)
  }
  await db.transaction('rw', TABLES, async () => {
    for (const t of TABLES) {
      await db.table(t).clear()
      await db.table(t).bulkAdd(payload.data[t] || [])
    }
  })
  if (payload.settings) setSettings(payload.settings)
}

/** ขอให้เบราว์เซอร์ไม่ลบข้อมูลเองเมื่อพื้นที่เครื่องเหลือน้อย */
export async function requestPersistence() {
  if (!navigator.storage?.persist) return false
  if (await navigator.storage.persisted()) return true
  return navigator.storage.persist()
}
