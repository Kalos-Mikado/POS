import { useEffect, useState } from 'react'
import { initial } from '../lib/format'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { hashSecret, normalizeRecovery, ROLES, setCurrentStaff, verifyPin } from '../hooks/useStaff'
import { getSettings, setSettings } from '../hooks/useSettings'

const MAX_TRIES = 5
const LOCK_MS = 30000

/** หน้าจอเลือกพนักงานและใส่ PIN */
export default function LockScreen() {
  const staff = useLiveQuery(() => db.staff.filter((s) => s.active !== 0).sortBy('name'), [])
  const [who, setWho] = useState(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [tries, setTries] = useState(0)
  const [lockedUntil, setLockedUntil] = useState(0)
  const [now, setNow] = useState(Date.now())
  const [recovery, setRecovery] = useState(false)

  const locked = lockedUntil > now
  useEffect(() => {
    if (!locked) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [locked])

  const submit = async (value) => {
    if (locked || !who) return
    if (await verifyPin(who, value)) {
      setCurrentStaff(who.id)
      return
    }
    const n = tries + 1
    setTries(n)
    setPin('')
    if (n >= MAX_TRIES) {
      setLockedUntil(Date.now() + LOCK_MS)
      setNow(Date.now())
      setTries(0)
      setError(`ใส่ผิด ${MAX_TRIES} ครั้ง รอ 30 วินาที`)
    } else setError(`PIN ไม่ถูกต้อง (เหลืออีก ${MAX_TRIES - n} ครั้ง)`)
  }

  const press = (d) => {
    if (locked) return
    setError('')
    const next = (pin + d).slice(0, 6)
    setPin(next)
    // PIN ยาว 4–6 หลัก: ลองตรวจอัตโนมัติเมื่อครบ 6 หลัก หรือกด ✓
    if (next.length === 6) submit(next)
  }

  useEffect(() => {
    const onKey = (e) => {
      if (!who) return
      if (/^\d$/.test(e.key)) press(e.key)
      else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1))
      else if (e.key === 'Enter' && pin.length >= 4) submit(pin)
      else if (e.key === 'Escape') setWho(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (recovery) return <Recovery onBack={() => setRecovery(false)} />

  return (
    <div className="flex min-h-full items-center justify-center bg-emerald-700 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-4 text-center">
          <div className="text-2xl font-bold text-emerald-700">EasyPOS</div>
          <div className="text-sm text-slate-500">{who ? `ใส่ PIN ของ ${who.name}` : 'เลือกผู้ใช้งาน'}</div>
        </div>

        {!who ? (
          <div className="grid grid-cols-2 gap-2">
            {staff?.map((s) => (
              <button
                key={s.id}
                className="card flex flex-col items-center gap-1 p-4 hover:border-emerald-400"
                onClick={() => {
                  setWho(s)
                  setPin('')
                  setError('')
                }}
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-xl font-bold text-emerald-700">
                  {initial(s.name)}
                </span>
                <span className="font-medium">{s.name}</span>
                <span className="text-xs text-slate-500">{ROLES[s.role]}</span>
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="mb-3 flex justify-center gap-3">
              {Array.from({ length: Math.max(4, pin.length) }, (_, i) => (
                <span key={i} className={`h-4 w-4 rounded-full ${i < pin.length ? 'bg-emerald-600' : 'bg-slate-200'}`} />
              ))}
            </div>
            <p className={`mb-3 h-5 text-center text-sm ${error ? 'text-rose-600' : 'text-slate-400'}`}>
              {locked ? `รออีก ${Math.ceil((lockedUntil - now) / 1000)} วินาที` : error || 'PIN 4–6 หลัก'}
            </p>
            <div className="grid grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                <Key key={d} onClick={() => press(d)} disabled={locked}>
                  {d}
                </Key>
              ))}
              <Key onClick={() => setPin((p) => p.slice(0, -1))} disabled={locked} aria-label="ลบ">
                ⌫
              </Key>
              <Key onClick={() => press('0')} disabled={locked}>
                0
              </Key>
              <Key onClick={() => submit(pin)} disabled={locked || pin.length < 4} primary aria-label="ตกลง">
                ✓
              </Key>
            </div>
            <button className="mt-4 w-full text-sm text-slate-500" onClick={() => setWho(null)}>
              ← เปลี่ยนผู้ใช้
            </button>
          </>
        )}

        <button className="mt-4 w-full text-xs text-slate-400 underline" onClick={() => setRecovery(true)}>
          ลืม PIN เจ้าของ? ใช้รหัสกู้คืน
        </button>
      </div>
    </div>
  )
}

const Key = ({ primary, ...props }) => (
  <button
    {...props}
    className={`h-14 rounded-xl text-2xl font-medium transition active:scale-95 disabled:opacity-30 ${
      primary ? 'bg-emerald-600 text-white' : 'bg-slate-100 hover:bg-slate-200'
    }`}
  />
)

/** รหัสกู้คืน: ปิดระบบ PIN ชั่วคราว เพื่อให้เข้าไปตั้ง PIN ใหม่ได้ */
function Recovery({ onBack }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const submit = async (e) => {
    e.preventDefault()
    const s = getSettings()
    if (!s.recoveryHash || (await hashSecret(normalizeRecovery(code), s.recoverySalt)) !== s.recoveryHash) {
      return setError('รหัสกู้คืนไม่ถูกต้อง')
    }
    setSettings({ staffEnabled: false })
    setCurrentStaff(null)
    alert('ปิดระบบ PIN แล้ว ไปที่หน้า "ตั้งค่า" เพื่อตั้ง PIN ใหม่และเปิดระบบอีกครั้ง')
  }
  return (
    <div className="flex min-h-full items-center justify-center bg-emerald-700 p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-6 shadow-xl">
        <h2 className="text-lg font-semibold">ใช้รหัสกู้คืน</h2>
        <p className="text-sm text-slate-600">ใส่รหัสกู้คืนที่ได้ตอนเปิดระบบพนักงาน (รูปแบบ XXXX-XXXX)</p>
        <input className="input text-center font-mono text-lg tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <button className="btn-primary w-full">ยืนยัน</button>
        <button type="button" className="w-full text-sm text-slate-500" onClick={onBack}>
          ← กลับ
        </button>
      </form>
    </div>
  )
}
