import { shortId } from '../cloud/ids'
import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { adjustPoints, db } from '../db/db'
import { baht, dateOnly, dateTime, initial } from '../lib/format'
import { useSettings } from '../hooks/useSettings'
import { useStaff } from '../hooks/useStaff'
import Modal from '../components/Modal'
import CustomerPicker, { normPhone } from '../components/CustomerPicker'
import ReceiptModal from '../components/Receipt'
import { logAudit } from '../lib/audit'

const SORTS = {
  recent: { label: 'มาล่าสุด', fn: (a, b) => (b.lastVisitAt || b.createdAt || 0) - (a.lastVisitAt || a.createdAt || 0) },
  spent: { label: 'ซื้อมากสุด', fn: (a, b) => (b.totalSpent || 0) - (a.totalSpent || 0) },
  points: { label: 'แต้มมากสุด', fn: (a, b) => b.points - a.points },
}
const REASON = { earn: 'ได้จากการซื้อ', redeem: 'ใช้เป็นส่วนลด', void: 'ยกเลิกบิล', adjust: 'ปรับโดยเจ้าของ', opening: 'ยอดยกมา' }

export default function Customers() {
  const [settings] = useSettings()
  const [q, setQ] = useState('')
  const [sort, setSort] = useState('recent')
  const [openId, setOpenId] = useState(null)
  const [adding, setAdding] = useState(false)

  const customers = useLiveQuery(() => db.customers.toArray(), [])
  const t = q.trim().toLowerCase()
  const digits = normPhone(q)
  const list = (customers || [])
    .filter((c) => !t || c.name.toLowerCase().includes(t) || (digits.length >= 3 && c.phone.includes(digits)))
    .sort(SORTS[sort].fn)

  return (
    <div className="mx-auto max-w-4xl space-y-3 p-4 pb-8">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <span aria-hidden>👥</span>
            ลูกค้า / สมาชิก
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">ค้นหาด้วยชื่อหรือเบอร์ แตะเพื่อดูประวัติซื้อและแต้ม</p>
        </div>
        <button className="btn-primary" onClick={() => setAdding(true)}>
          + เพิ่มลูกค้า
        </button>
      </div>
      {!settings.pointsEnabled && (
        <p className="rounded-lg bg-slate-100 p-2 text-sm text-slate-600">ระบบแต้มสะสมปิดอยู่ เปิดได้ที่หน้า "ตั้งค่า"</p>
      )}
      <div className="flex flex-wrap gap-2">
        <input className="input max-w-xs" placeholder="ค้นหาเบอร์โทร / ชื่อ" value={q} onChange={(e) => setQ(e.target.value)} />
        {Object.entries(SORTS).map(([k, s]) => (
          <button key={k} className={sort === k ? 'btn-primary px-3 py-1' : 'btn-ghost px-3 py-1'} onClick={() => setSort(k)}>
            {s.label}
          </button>
        ))}
      </div>
      <div className="text-sm text-slate-500">ทั้งหมด {customers?.length ?? 0} คน</div>

      <div className="card divide-y divide-slate-100">
        {list.map((c) => (
          <button key={c.id} className="flex w-full items-center gap-3 p-3 text-left hover:bg-slate-50" onClick={() => setOpenId(c.id)}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-100 font-bold text-sky-700">{initial(c.name)}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{c.name}</span>
              <span className="text-xs text-slate-500">
                {c.phone} · มาล่าสุด {c.lastVisitAt ? dateOnly(c.lastVisitAt) : '–'}
              </span>
            </span>
            <span className="text-right text-sm">
              <span className="block font-semibold text-amber-600">{c.points} แต้ม</span>
              <span className="text-xs text-slate-500">ซื้อรวม ฿{baht(c.totalSpent)}</span>
            </span>
          </button>
        ))}
        {customers && list.length === 0 && <p className="p-8 text-center text-slate-400">ไม่พบลูกค้า</p>}
      </div>

      {adding && (
        <CustomerPicker
          onPick={(c) => {
            setAdding(false)
            setOpenId(c.id)
          }}
          onClose={() => setAdding(false)}
        />
      )}
      {openId && <CustomerDetail id={openId} onClose={() => setOpenId(null)} />}
    </div>
  )
}

function CustomerDetail({ id, onClose }) {
  const { isOwner } = useStaff()
  const c = useLiveQuery(() => db.customers.get(id), [id])
  const orders = useLiveQuery(() => db.orders.where({ customerId: id }).reverse().sortBy('createdAt'), [id])
  const pts = useLiveQuery(() => db.pointTx.where({ customerId: id }).reverse().sortBy('createdAt'), [id])
  const [edit, setEdit] = useState(null)
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState(null)
  const [tab, setTab] = useState('orders')

  if (!c) return null
  const paid = (orders || []).filter((o) => o.status === 'paid')

  const save = async () => {
    const phone = normPhone(edit.phone)
    if (!edit.name.trim()) return setError('กรุณาใส่ชื่อ')
    if (phone.length < 9) return setError('เบอร์โทรต้องมีอย่างน้อย 9 หลัก')
    try {
      await db.customers.update(id, { name: edit.name.trim(), phone, note: edit.note })
      setEdit(null)
      setError('')
    } catch (err) {
      setError(err.name === 'ConstraintError' ? 'เบอร์นี้มีลูกค้าใช้แล้ว' : err.message)
    }
  }

  const adjust = async () => {
    const v = prompt('ปรับแต้ม (ใส่ + เพื่อเพิ่ม / − เพื่อลด เช่น 10 หรือ -5)')
    const n = parseInt(v)
    if (!n) return
    const note = prompt('เหตุผล (ไม่บังคับ)') || ''
    await adjustPoints(id, n, note)
    logAudit('points', `"${c.name}" ${n > 0 ? '+' : ''}${n} แต้ม${note ? ` (${note})` : ''}`)
  }

  const remove = async () => {
    if (orders.length) return alert('ลูกค้ารายนี้มีประวัติการซื้อ จึงลบไม่ได้ (เพื่อให้รายงานย้อนหลังถูกต้อง)')
    if (confirm(`ลบลูกค้า "${c.name}"?`)) {
      await db.transaction('rw', db.customers, db.pointTx, async () => {
        await db.pointTx.where({ customerId: id }).delete()
        await db.customers.delete(id)
      })
      logAudit('customer-delete', `ลบลูกค้า "${c.name}"`)
      onClose()
    }
  }

  return (
    <Modal title="ข้อมูลลูกค้า" onClose={onClose} wide>
      {edit ? (
        <div className="space-y-3">
          <div>
            <span className="label">ชื่อ</span>
            <input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          </div>
          <div>
            <span className="label">เบอร์โทร</span>
            <input className="input" inputMode="tel" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />
          </div>
          <div>
            <span className="label">หมายเหตุ</span>
            <input className="input" value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} />
          </div>
          {error && <p className="text-sm text-rose-600">{error}</p>}
          <div className="flex gap-2">
            {isOwner && (
              <button className="btn-ghost text-rose-600" onClick={remove}>
                ลบ
              </button>
            )}
            <button className="btn-ghost ml-auto" onClick={() => setEdit(null)}>
              ยกเลิก
            </button>
            <button className="btn-primary" onClick={save}>
              บันทึก
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="mb-4 flex items-start gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-sky-100 text-xl font-bold text-sky-700">{initial(c.name)}</span>
            <div className="flex-1">
              <div className="text-lg font-semibold">{c.name}</div>
              <div className="text-sm text-slate-500">{c.phone}</div>
              {c.note && <div className="text-sm text-slate-500">📝 {c.note}</div>}
            </div>
            <button className="btn-ghost px-3 py-1 text-sm" onClick={() => setEdit({ name: c.name, phone: c.phone, note: c.note || '' })}>
              แก้ไข
            </button>
          </div>
          <div className="mb-4 grid grid-cols-3 gap-2 text-center">
            <Stat label="แต้มคงเหลือ" value={c.points} accent />
            <Stat label="ซื้อรวม" value={`฿${baht(c.totalSpent)}`} />
            <Stat label="จำนวนครั้ง" value={paid.length} />
          </div>
          {isOwner && (
            <button className="btn-ghost mb-3 w-full text-sm" onClick={adjust}>
              ± ปรับแต้มด้วยมือ
            </button>
          )}
          <div className="mb-2 flex gap-2">
            <button className={tab === 'orders' ? 'btn-primary px-3 py-1 text-sm' : 'btn-ghost px-3 py-1 text-sm'} onClick={() => setTab('orders')}>
              ประวัติการซื้อ
            </button>
            <button className={tab === 'points' ? 'btn-primary px-3 py-1 text-sm' : 'btn-ghost px-3 py-1 text-sm'} onClick={() => setTab('points')}>
              ประวัติแต้ม
            </button>
          </div>
          {tab === 'orders' ? (
            <ul className="divide-y divide-slate-100 text-sm">
              {orders?.slice(0, 50).map((o) => (
                <li key={o.id}>
                  <button className="flex w-full justify-between py-2 text-left hover:bg-slate-50" onClick={() => setReceipt(o.id)}>
                    <span>
                      #{shortId(o.id)} {o.status === 'void' && <span className="text-rose-600">(ยกเลิก)</span>}
                      <div className="text-xs text-slate-400">{dateTime(o.createdAt)}</div>
                    </span>
                    <span className="font-medium">฿{baht(o.total)}</span>
                  </button>
                </li>
              ))}
              {orders?.length === 0 && <li className="py-4 text-center text-slate-400">ยังไม่มีประวัติการซื้อ</li>}
            </ul>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {pts?.slice(0, 50).map((p) => (
                <li key={p.id} className="flex justify-between py-2">
                  <span>
                    {REASON[p.reason] || p.reason}
                    {p.orderId && <span className="text-slate-400"> · บิล #{shortId(p.orderId)}</span>}
                    {p.note && <span className="text-slate-400"> · {p.note}</span>}
                    <div className="text-xs text-slate-400">{dateTime(p.createdAt)}</div>
                  </span>
                  <span className={p.qty < 0 ? 'text-rose-600' : 'text-emerald-700'}>
                    {p.qty > 0 ? '+' : ''}
                    {p.qty}
                  </span>
                </li>
              ))}
              {pts?.length === 0 && <li className="py-4 text-center text-slate-400">ยังไม่มีประวัติแต้ม</li>}
            </ul>
          )}
        </>
      )}
      {receipt && <ReceiptModal orderId={receipt} onClose={() => setReceipt(null)} />}
    </Modal>
  )
}

const Stat = ({ label, value, accent }) => (
  <div className="rounded-lg bg-slate-50 p-2">
    <div className="text-xs text-slate-500">{label}</div>
    <div className={`text-lg font-bold ${accent ? 'text-amber-600' : ''}`}>{value}</div>
  </div>
)
