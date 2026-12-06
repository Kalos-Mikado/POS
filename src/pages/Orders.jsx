import { shortId } from '../cloud/ids'
import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, voidOrder } from '../db/db'
import { baht, dateTime, fromDateInput, startOfDay, toDateInput } from '../lib/format'
import ReceiptModal from '../components/Receipt'
import { useStaff } from '../hooks/useStaff'

const DAY = 86400000

export default function Orders() {
  const [day, setDay] = useState(toDateInput(Date.now()))
  const [openId, setOpenId] = useState(null)
  const from = fromDateInput(day)
  const orders = useLiveQuery(
    () => db.orders.where('createdAt').between(from, from + DAY, true, false).reverse().toArray(),
    [from],
  )
  const paid = (orders || []).filter((o) => o.status === 'paid')
  const sum = paid.reduce((s, o) => s + o.total, 0)

  const shift = (d) => setDay(toDateInput(from + d * DAY + DAY / 2))
  const isToday = from === startOfDay()

  return (
    <div className="mx-auto max-w-3xl space-y-3 p-4">
      <div className=" min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <span aria-hidden>🧾</span>
            ประวัติบิล
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">แตะบิลเพื่อดูใบเสร็จ พิมพ์ซ้ำ หรือยกเลิก (เจ้าของเท่านั้น)</p>
        </div>
      <div className="flex items-center gap-2">
        <button className="btn-ghost px-3" onClick={() => shift(-1)} aria-label="วันก่อนหน้า">
          ‹
        </button>
        <input type="date" className="input max-w-48" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
        <button className="btn-ghost px-3" onClick={() => shift(1)} disabled={isToday} aria-label="วันถัดไป">
          ›
        </button>
        <div className="ml-auto text-right text-sm">
          <div className="text-slate-500">{paid.length} บิล</div>
          <div className="text-lg font-bold text-emerald-700">฿{baht(sum)}</div>
        </div>
      </div>

      <div className="card divide-y divide-slate-100">
        {orders?.map((o) => (
          <button key={o.id} className="flex w-full items-center gap-3 p-3 text-left hover:bg-slate-50" onClick={() => setOpenId(o.id)}>
            <div className="flex-1">
              <div className="font-medium">
                #{shortId(o.id)}{' '}
                {o.status === 'void' && <span className="rounded bg-rose-100 px-1.5 text-xs text-rose-700">ยกเลิก</span>}
              </div>
              <div className="text-xs text-slate-500">
                {dateTime(o.createdAt)} · {o.method === 'cash' ? 'เงินสด' : 'พร้อมเพย์'}
                {o.staffName && ` · ${o.staffName}`}
                {o.customerName && ` · 👤 ${o.customerName}`}
              </div>
            </div>
            <div className={`font-semibold ${o.status === 'void' ? 'text-slate-400 line-through' : ''}`}>฿{baht(o.total)}</div>
          </button>
        ))}
        {orders?.length === 0 && <p className="p-8 text-center text-slate-400">ไม่มีบิลในวันนี้</p>}
      </div>

      {openId && (
        <ReceiptModal
          orderId={openId}
          onClose={() => setOpenId(null)}
          extraActions={<VoidButton orderId={openId} />}
        />
      )}
    </div>
  )
}

function VoidButton({ orderId }) {
  const { isOwner, current } = useStaff()
  const order = useLiveQuery(() => db.orders.get(orderId), [orderId])
  if (!order || order.status === 'void') return null
  if (!isOwner) return <span className="mr-auto self-center text-xs text-slate-400">ยกเลิกบิลได้เฉพาะเจ้าของ</span>
  return (
    <button
      className="btn-ghost mr-auto text-rose-600"
      onClick={async () => {
        if (confirm('ยกเลิกบิลนี้? สินค้าจะถูกคืนเข้าสต็อก แต้มลูกค้าจะถูกคืน และไม่นับในยอดขาย')) await voidOrder(orderId, current)
      }}
    >
      ยกเลิกบิล
    </button>
  )
}
