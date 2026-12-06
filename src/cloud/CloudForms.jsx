import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { createShop, joinShop, relogin } from './sync'
import { isValidShopCode, normShopCode } from './supabase'
import { getCloud, setCloud } from './state'

const guessDeviceName = () => {
  const ua = navigator.userAgent
  if (/iPad/.test(ua)) return 'iPad'
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'มือถือ Android' : 'แท็บเล็ต Android'
  if (/Mac/.test(ua)) return 'Mac'
  if (/Windows/.test(ua)) return 'คอมพิวเตอร์'
  return 'เครื่องขาย'
}

function useBusy() {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const run = async (label, fn) => {
    setError('')
    setBusy(label)
    try {
      await fn()
    } catch (err) {
      setError(err.message || String(err))
    } finally {
      setBusy('')
    }
  }
  return { busy, setBusy, error, setError, run }
}

/** สร้างร้านใหม่บนคลาวด์ (ใช้ข้อมูลในเครื่องนี้ตั้งต้น) */
export function CreateShopForm({ onDone, onCancel }) {
  const [code, setCode] = useState('')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [name, setName] = useState(guessDeviceName())
  const { busy, error, setError, run } = useBusy()

  const submit = (e) => {
    e.preventDefault()
    const c = normShopCode(code)
    if (!isValidShopCode(c)) return setError('รหัสร้านใช้ a-z, 0-9 และ - ยาว 4–30 ตัว')
    if (pw.length < 6) return setError('รหัสผ่านร้านอย่างน้อย 6 ตัวอักษร')
    if (pw !== pw2) return setError('รหัสผ่านสองช่องไม่ตรงกัน')
    run('กำลังสร้างร้าน…', async () => {
      await createShop({ code: c, password: pw, deviceName: name.trim() || guessDeviceName() })
      onDone?.()
    })
  }

  return (
    <form className="space-y-3" onSubmit={submit}>
      <div>
        <label className="label">รหัสร้าน (ใช้ตอนเพิ่มเครื่องอื่น)</label>
        <input className="input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="เช่น ร้านป้าแดง → padaeng-shop" autoCapitalize="none" autoComplete="off" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label">รหัสผ่านร้าน</label>
          <input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
        </div>
        <div>
          <label className="label">ยืนยันรหัสผ่าน</label>
          <input className="input" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
        </div>
      </div>
      <div>
        <label className="label">ชื่อเครื่องนี้</label>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <p className="text-xs text-slate-500">
        จดรหัสร้านและรหัสผ่านไว้ให้ดี เครื่องอื่นต้องใช้ทั้งสองอย่างจึงจะเข้าร้านได้ ข้อมูลที่อยู่ในเครื่องนี้ตอนนี้จะถูกส่งขึ้นคลาวด์เป็นข้อมูลตั้งต้นของร้าน
      </p>
      {error && <p className="text-sm text-rose-600">{error}</p>}
      <div className="flex gap-2">
        {onCancel && (
          <button type="button" className="btn-ghost flex-1" onClick={onCancel} disabled={!!busy}>
            ย้อนกลับ
          </button>
        )}
        <button className="btn-primary flex-1" disabled={!!busy}>
          {busy || '☁️ สร้างร้าน'}
        </button>
      </div>
    </form>
  )
}

/** เข้าร่วมร้านที่สร้างไว้แล้ว */
export function JoinShopForm({ onDone, onCancel }) {
  const [code, setCode] = useState('')
  const [pw, setPw] = useState('')
  const [name, setName] = useState(guessDeviceName())
  const { busy, setBusy, error, setError, run } = useBusy()
  const hasData = useLiveQuery(async () => (await db.products.count()) + (await db.orders.count()) > 0, [])

  const submit = (e) => {
    e.preventDefault()
    const c = normShopCode(code)
    if (!c || !pw) return setError('กรุณาใส่รหัสร้านและรหัสผ่าน')
    if (hasData && !confirm('ข้อมูลที่อยู่ในเครื่องนี้ตอนนี้จะถูกแทนที่ด้วยข้อมูลของร้าน ดำเนินการต่อ?')) return
    run('กำลังเข้าร่วม…', async () => {
      await joinShop({ code: c, password: pw, deviceName: name.trim() || guessDeviceName() }, setBusy)
      onDone?.()
    })
  }

  return (
    <form className="space-y-3" onSubmit={submit}>
      <div>
        <label className="label">รหัสร้าน</label>
        <input className="input" value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="none" autoComplete="username" autoFocus />
      </div>
      <div>
        <label className="label">รหัสผ่านร้าน</label>
        <input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
      </div>
      <div>
        <label className="label">ชื่อเครื่องนี้</label>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      {hasData && (
        <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-800">
          เครื่องนี้มีข้อมูลอยู่แล้ว เมื่อเข้าร่วมร้าน ข้อมูลเดิมในเครื่องจะถูกแทนด้วยข้อมูลของร้าน (ถ้าต้องการเก็บไว้ ให้สำรองเป็นไฟล์ก่อน)
        </p>
      )}
      {error && <p className="text-sm text-rose-600">{error}</p>}
      <div className="flex gap-2">
        {onCancel && (
          <button type="button" className="btn-ghost flex-1" onClick={onCancel} disabled={!!busy}>
            ย้อนกลับ
          </button>
        )}
        <button className="btn-primary flex-1" disabled={!!busy}>
          {busy || '🔑 เข้าร่วมร้าน'}
        </button>
      </div>
    </form>
  )
}

const Shell = ({ children }) => (
  <div className="flex min-h-full items-center justify-center bg-slate-100 p-4">
    <div className="card w-full max-w-md space-y-4 p-6">
      <div className="text-center">
        <div className="text-3xl">🛒</div>
        <h1 className="text-xl font-bold text-emerald-700">EasyPOS</h1>
      </div>
      {children}
    </div>
  </div>
)

/** หน้าแรกของเครื่องใหม่: เลือกใช้เครื่องเดียว / สร้างร้าน / เข้าร่วมร้าน */
export function Welcome({ onLocal }) {
  const [view, setView] = useState('menu')
  const notice = getCloud().notice

  if (view === 'create')
    return (
      <Shell>
        <h2 className="font-semibold">สร้างร้านบนคลาวด์</h2>
        <CreateShopForm onCancel={() => setView('menu')} />
      </Shell>
    )
  if (view === 'join')
    return (
      <Shell>
        <h2 className="font-semibold">เข้าร่วมร้าน</h2>
        <JoinShopForm onCancel={() => setView('menu')} />
      </Shell>
    )

  return (
    <Shell>
      {notice && <p className="rounded-lg bg-amber-50 p-2 text-center text-sm text-amber-800">{notice}</p>}
      <p className="text-center text-sm text-slate-600">เลือกวิธีใช้งานเครื่องนี้</p>
      <button className="btn-primary w-full flex-col py-3" onClick={() => setView('join')}>
        <span className="text-base">🔑 เข้าร่วมร้านที่มีอยู่แล้ว</span>
        <span className="text-xs font-normal opacity-90">ใส่รหัสร้าน + รหัสผ่าน ข้อมูลและพนักงานจะตรงกันทุกเครื่อง</span>
      </button>
      <button className="btn-ghost w-full flex-col py-3" onClick={() => setView('create')}>
        <span className="text-base">☁️ สร้างร้านใหม่บนคลาวด์</span>
        <span className="text-xs font-normal text-slate-500">สำหรับเจ้าของร้าน ใช้หลายเครื่องพร้อมกันได้</span>
      </button>
      <button
        className="btn-ghost w-full flex-col py-3"
        onClick={() => {
          setCloud({ mode: 'local', notice: undefined })
          onLocal?.()
        }}
      >
        <span className="text-base">📱 ใช้เครื่องนี้เครื่องเดียว</span>
        <span className="text-xs font-normal text-slate-500">ไม่ต้องใช้อินเทอร์เน็ต เปลี่ยนเป็นคลาวด์ทีหลังได้ในหน้าตั้งค่า</span>
      </button>
    </Shell>
  )
}

/** ต้องใส่รหัสผ่านร้านอีกครั้ง (เจ้าของเปลี่ยนรหัสผ่าน หรือการล็อกอินหมดอายุ) */
export function ReLogin({ onLeave }) {
  const [pw, setPw] = useState('')
  const { busy, error, run } = useBusy()
  const { shopCode } = getCloud()
  return (
    <Shell>
      <h2 className="text-center font-semibold">ใส่รหัสผ่านร้านอีกครั้ง</h2>
      <p className="text-center text-sm text-slate-600">
        ร้าน <b>{shopCode}</b> · รหัสผ่านร้านอาจถูกเปลี่ยน ข้อมูลที่ขายไว้ในเครื่องนี้ยังอยู่ครบ และจะส่งขึ้นคลาวด์หลังเข้าสู่ระบบ
      </p>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          run('กำลังตรวจสอบ…', () => relogin(pw))
        }}
      >
        <input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus placeholder="รหัสผ่านร้าน" />
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <button className="btn-primary w-full" disabled={!!busy || !pw}>
          {busy || 'เข้าสู่ระบบ'}
        </button>
      </form>
      <button className="w-full text-sm text-slate-500 underline" onClick={onLeave}>
        ออกจากร้านนี้
      </button>
    </Shell>
  )
}
