import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { dateTime } from '../lib/format'
import { useStaff } from '../hooks/useStaff'
import Modal from '../components/Modal'
import { CreateShopForm, JoinShopForm } from './CloudForms'
import { getCloud, subscribeCloud } from './state'
import { cloudAvailable } from './supabase'
import {
  changeShopPassword, leaveShop, listDevices, renameDevice, revokeDevice, syncNow, useSyncStatus,
} from './sync'

export const useCloud = () => useSyncExternalStore(subscribeCloud, getCloud)

const STATE_TEXT = {
  idle: ['✅', 'ซิงก์แล้ว'],
  syncing: ['🔄', 'กำลังซิงก์…'],
  offline: ['📴', 'ออฟไลน์ (จะส่งเมื่อกลับมาออนไลน์)'],
  error: ['⚠️', 'ซิงก์ไม่สำเร็จ'],
  auth: ['🔑', 'ต้องใส่รหัสผ่านร้านใหม่'],
}

export function SyncBadge() {
  const s = useSyncStatus()
  const [icon] = STATE_TEXT[s.state] || STATE_TEXT.idle
  const label = s.pending ? `รอส่ง ${s.pending}` : s.state === 'idle' ? 'ซิงก์แล้ว' : STATE_TEXT[s.state]?.[1]
  return (
    <span title={s.error || label} className="text-xl leading-none">
      {s.pending && s.state !== 'syncing' ? '⏳' : icon}
    </span>
  )
}

export default function CloudSettings() {
  const cloud = useCloud()
  const staff = useStaff()
  const [view, setView] = useState(null) // 'create' | 'join'

  if (!cloudAvailable) return null
  if (staff.enabled && !staff.isOwner) return null

  if (cloud.mode !== 'cloud') {
    return (
      <section className="card space-y-3 p-4">
        <h2 className="font-semibold">☁️ ใช้หลายเครื่อง (ซิงก์คลาวด์)</h2>
        {!view && (
          <>
            <p className="text-sm text-slate-600">
              ตอนนี้ข้อมูลอยู่ในเครื่องนี้เครื่องเดียว สร้างร้านบนคลาวด์เพื่อให้เครื่องอื่นเข้าร่วมด้วย "รหัสร้าน" แล้วใช้ข้อมูลสินค้า บิล ลูกค้า และพนักงาน (PIN) ชุดเดียวกัน
            </p>
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" onClick={() => setView('create')}>
                ☁️ สร้างร้านจากข้อมูลเครื่องนี้
              </button>
              <button className="btn-ghost" onClick={() => setView('join')}>
                🔑 เข้าร่วมร้านที่มีอยู่
              </button>
            </div>
          </>
        )}
        {view === 'create' && <CreateShopForm onCancel={() => setView(null)} onDone={() => setView(null)} />}
        {view === 'join' && <JoinShopForm onCancel={() => setView(null)} onDone={() => setView(null)} />}
      </section>
    )
  }

  return <CloudConnected cloud={cloud} />
}

function CloudConnected({ cloud }) {
  const s = useSyncStatus()
  const [devices, setDevices] = useState(null)
  const [error, setError] = useState('')
  const [modal, setModal] = useState(null) // 'password' | 'leave'
  const [icon, text] = STATE_TEXT[s.state] || STATE_TEXT.idle

  const load = useCallback(() => {
    listDevices().then(setDevices, (e) => setError(e.message))
  }, [])
  useEffect(load, [load])

  const act = async (fn) => {
    setError('')
    try {
      await fn()
      load()
    } catch (e) {
      setError(e.message)
    }
  }

  return (
    <section className="card space-y-3 p-4">
      <h2 className="font-semibold">☁️ ร้านบนคลาวด์</h2>
      <div className="grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-lg bg-slate-50 p-2">
          <div className="text-xs text-slate-500">รหัสร้าน</div>
          <div className="font-mono text-base font-semibold">{cloud.shopCode}</div>
        </div>
        <div className="rounded-lg bg-slate-50 p-2">
          <div className="text-xs text-slate-500">เครื่องนี้</div>
          <div className="font-semibold">
            {cloud.deviceName} <span className="text-xs font-normal text-slate-400">#{cloud.deviceNo}</span>
          </div>
        </div>
      </div>
      <div className={`flex items-center gap-2 rounded-lg p-2 text-sm ${s.state === 'error' ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-800'}`}>
        <span>{icon}</span>
        <span className="flex-1">
          {text}
          {s.pending > 0 && ` · รอส่ง ${s.pending} รายการ`}
          {s.lastSyncAt && <span className="block text-xs opacity-75">ล่าสุด {dateTime(s.lastSyncAt)}</span>}
          {s.state === 'error' && s.error && <span className="block text-xs">{s.error}</span>}
        </span>
        <button className="btn-ghost px-3 py-1 text-sm" onClick={() => syncNow(0)}>
          ซิงก์เดี๋ยวนี้
        </button>
      </div>
      <p className="text-xs text-slate-500">
        เพิ่มเครื่อง: เปิด EasyPOS ที่เครื่องใหม่ → "เข้าร่วมร้านที่มีอยู่แล้ว" → ใส่รหัสร้านและรหัสผ่านร้าน จากนั้นพนักงานใช้ PIN เดิมได้ทันที
      </p>

      <div>
        <h3 className="mb-1 text-sm font-semibold">เครื่องในร้าน</h3>
        {!devices && !error && <p className="text-sm text-slate-400">กำลังโหลด…</p>}
        <ul className="divide-y divide-slate-100 text-sm">
          {devices?.map((d) => (
            <li key={d.device_no} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <div className={d.revoked ? 'text-slate-400 line-through' : ''}>
                  {d.name}
                  {d.device_no === cloud.deviceNo && <span className="ml-1 text-xs text-emerald-700">(เครื่องนี้)</span>}
                </div>
                <div className="text-xs text-slate-400">ใช้งานล่าสุด {dateTime(new Date(d.last_seen).getTime())}</div>
              </div>
              <button
                className="text-xs text-slate-500 underline"
                onClick={() => {
                  const name = prompt('ชื่อเครื่อง', d.name)
                  if (name?.trim()) act(() => renameDevice(d.device_no, name.trim()))
                }}
              >
                เปลี่ยนชื่อ
              </button>
              {!d.revoked && d.device_no !== cloud.deviceNo && (
                <button
                  className="text-xs text-rose-600 underline"
                  onClick={() => confirm(`ถอด "${d.name}" ออกจากร้าน? เครื่องนั้นจะถูกลบข้อมูลร้านออกเมื่อออนไลน์ครั้งถัดไป`) && act(() => revokeDevice(d.device_no))}
                >
                  ถอดออก
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
      {error && <p className="text-sm text-rose-600">{error}</p>}

      <div className="flex flex-wrap gap-2">
        <button className="btn-ghost" onClick={() => setModal('password')}>
          🔑 เปลี่ยนรหัสผ่านร้าน
        </button>
        <button className="btn-ghost text-rose-600" onClick={() => setModal('leave')}>
          ออกจากร้าน
        </button>
      </div>

      {modal === 'password' && <PasswordModal onClose={() => setModal(null)} />}
      {modal === 'leave' && <LeaveModal pending={s.pending} onClose={() => setModal(null)} />}
    </section>
  )
}

function PasswordModal({ onClose }) {
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    if (pw.length < 6) return setMsg('อย่างน้อย 6 ตัวอักษร')
    if (pw !== pw2) return setMsg('รหัสผ่านสองช่องไม่ตรงกัน')
    setBusy(true)
    try {
      await changeShopPassword(pw)
      onClose()
      alert('เปลี่ยนรหัสผ่านร้านแล้ว เครื่องอื่นต้องใส่รหัสผ่านใหม่ก่อนใช้งานต่อ')
    } catch (err) {
      setMsg(err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="เปลี่ยนรหัสผ่านร้าน" onClose={onClose}>
      <form className="space-y-3" onSubmit={submit}>
        <input className="input" type="password" placeholder="รหัสผ่านใหม่" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" autoFocus />
        <input className="input" type="password" placeholder="ยืนยันรหัสผ่านใหม่" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
        <p className="text-xs text-slate-500">ทุกเครื่องยกเว้นเครื่องนี้จะต้องใส่รหัสผ่านใหม่ (ใช้เมื่อพนักงานลาออก หรือรหัสหลุด)</p>
        {msg && <p className="text-sm text-rose-600">{msg}</p>}
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? 'กำลังบันทึก…' : 'บันทึก'}
        </button>
      </form>
    </Modal>
  )
}

function LeaveModal({ pending, onClose }) {
  const [busy, setBusy] = useState(false)
  const leave = async (keepData) => {
    setBusy(true)
    await leaveShop({ keepData })
    setBusy(false)
    onClose()
  }
  return (
    <Modal title="ออกจากร้านบนคลาวด์?" onClose={onClose}>
      {pending > 0 && (
        <p className="mb-3 rounded-lg bg-amber-50 p-2 text-sm text-amber-800">
          ยังมี {pending} รายการที่ยังไม่ได้ส่งขึ้นคลาวด์ ถ้าออกตอนนี้เครื่องอื่นจะไม่เห็นรายการเหล่านี้
        </p>
      )}
      <div className="space-y-2">
        <button className="btn-ghost w-full" disabled={busy} onClick={() => leave(true)}>
          เก็บข้อมูลไว้ใช้เครื่องนี้เครื่องเดียว
        </button>
        <button className="btn-danger w-full" disabled={busy} onClick={() => confirm('ลบข้อมูลร้านทั้งหมดออกจากเครื่องนี้? (ข้อมูลบนคลาวด์ยังอยู่)') && leave(false)}>
          ลบข้อมูลร้านออกจากเครื่องนี้
        </button>
        <button className="w-full py-2 text-sm text-slate-500" onClick={onClose}>
          ยกเลิก
        </button>
      </div>
    </Modal>
  )
}
