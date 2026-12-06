import { useState } from 'react'
import { initial } from '../lib/format'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import Modal from './Modal'

export const normPhone = (s) => String(s || '').replace(/\D/g, '')

/** ค้นหาลูกค้าด้วยเบอร์โทร/ชื่อ หรือเพิ่มลูกค้าใหม่ได้ทันที */
export default function CustomerPicker({ onPick, onClose }) {
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')

  const results = useLiveQuery(async () => {
    const t = q.trim().toLowerCase()
    const digits = normPhone(q)
    const all = await db.customers.toArray()
    return all
      .filter((c) => !t || c.name.toLowerCase().includes(t) || (digits.length >= 3 && c.phone.includes(digits)))
      .sort((a, b) => (b.lastVisitAt || 0) - (a.lastVisitAt || 0))
      .slice(0, 30)
  }, [q])

  const startAdd = () => {
    setAdding(true)
    setError('')
    if (!/\d/.test(q)) setName(q.trim())
  }

  const add = async (e) => {
    e.preventDefault()
    const phone = normPhone(q)
    if (!name.trim()) return setError('กรุณาใส่ชื่อลูกค้า')
    if (phone.length < 9) return setError('เบอร์โทรต้องมีอย่างน้อย 9 หลัก')
    try {
      const id = await db.customers.add({ name: name.trim(), phone, points: 0, totalSpent: 0, createdAt: Date.now() })
      onPick(await db.customers.get(id))
    } catch (err) {
      setError(err.name === 'ConstraintError' ? 'เบอร์นี้มีลูกค้าใช้แล้ว' : err.message)
    }
  }

  return (
    <Modal title="เลือกลูกค้า" onClose={onClose}>
      <input
        className="input mb-3"
        placeholder="ค้นหาเบอร์โทร หรือชื่อ"
        inputMode={adding ? 'tel' : 'search'}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        autoFocus
      />
      {adding ? (
        <form onSubmit={add} className="space-y-3">
          <div>
            <span className="label">เบอร์โทร</span>
            <input className="input" inputMode="tel" value={q} onChange={(e) => setQ(e.target.value)} placeholder="08xxxxxxxx" />
          </div>
          <div>
            <span className="label">ชื่อลูกค้า</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </div>
          {error && <p className="text-sm text-rose-600">{error}</p>}
          <div className="flex gap-2">
            <button type="button" className="btn-ghost" onClick={() => setAdding(false)}>
              ยกเลิก
            </button>
            <button className="btn-primary flex-1">บันทึกและเลือก</button>
          </div>
        </form>
      ) : (
        <>
          <ul className="max-h-80 divide-y divide-slate-100 overflow-auto">
            {results?.map((c) => (
              <li key={c.id}>
                <button className="flex w-full items-center gap-3 p-2 text-left hover:bg-slate-50" onClick={() => onPick(c)}>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-100 font-bold text-sky-700">
                    {initial(c.name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{c.name}</span>
                    <span className="text-xs text-slate-500">{c.phone}</span>
                  </span>
                  <span className="text-sm font-semibold text-amber-600">{c.points} แต้ม</span>
                </button>
              </li>
            ))}
            {results?.length === 0 && <li className="py-6 text-center text-sm text-slate-400">ไม่พบลูกค้า</li>}
          </ul>
          <button className="btn-ghost mt-3 w-full" onClick={startAdd}>
            + เพิ่มลูกค้าใหม่{q.trim() ? ` "${q.trim()}"` : ''}
          </button>
        </>
      )}
    </Modal>
  )
}
