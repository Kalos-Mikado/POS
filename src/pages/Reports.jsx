import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { baseQty, db } from '../db/db'
import { baht, startOfDay, toDateInput } from '../lib/format'
import { exportSalesReport } from '../lib/excel'

const DAY = 86400000
const monthStart = (offset = 0) => {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth() + offset, 1).getTime()
}
const monthLabel = (ts) => new Date(ts).toLocaleDateString('th-TH', { month: 'long', year: 'numeric' })

// ช่วงวันที่: from (รวม) ถึง to (ไม่รวม)
const RANGES = {
  today: { label: 'วันนี้', get: () => [startOfDay(), startOfDay() + DAY] },
  d7: { label: '7 วัน', get: () => [startOfDay() - 6 * DAY, startOfDay() + DAY] },
  d30: { label: '30 วัน', get: () => [startOfDay() - 29 * DAY, startOfDay() + DAY] },
  month: { label: 'เดือนนี้', get: () => [monthStart(0), monthStart(1)] },
  lastMonth: { label: 'เดือนก่อน', get: () => [monthStart(-1), monthStart(0)] },
}

export default function Reports() {
  const [range, setRange] = useState('today')
  const [exporting, setExporting] = useState(false)
  const [from, to] = RANGES[range].get()
  const days = Math.round((to - from) / DAY)

  const data = useLiveQuery(async () => {
    const orders = await db.orders.where('createdAt').between(from, to, true, false).filter((o) => o.status === 'paid').toArray()
    const items = await db.orderItems.where('orderId').anyOf(orders.map((o) => o.id)).toArray()
    return { orders, items }
  }, [from, to])

  const doExport = async () => {
    setExporting(true)
    try {
      const label = range === 'month' || range === 'lastMonth' ? monthLabel(from) : `${toDateInput(from)}_${toDateInput(to - 1)}`
      await exportSalesReport(from, to, label.replace(/\s+/g, '-'))
    } catch (e) {
      alert(`ส่งออกไม่สำเร็จ: ${e.message}`)
    }
    setExporting(false)
  }

  if (!data) return null
  const { orders, items } = data

  const sales = orders.reduce((s, o) => s + o.total, 0)
  const discount = orders.reduce((s, o) => s + o.discount + (o.pointDiscount || 0) + (o.promoDiscount || 0), 0)
  const pointDiscount = orders.reduce((s, o) => s + (o.pointDiscount || 0), 0)
  const memberSales = orders.filter((o) => o.customerId).reduce((s, o) => s + o.total, 0)
  // ยอดขายแยกตามพนักงาน (บิลเก่าก่อนเปิดระบบพนักงาน = "ไม่ระบุ")
  const byStaff = Object.values(
    orders.reduce((m, o) => {
      const k = o.staffName || 'ไม่ระบุ'
      m[k] ??= { name: k, bills: 0, total: 0 }
      m[k].bills++
      m[k].total += o.total
      return m
    }, {}),
  ).sort((a, b) => b.total - a.total)
  const cost = items.reduce((s, i) => s + (i.cost || 0) * i.qty, 0)
  const profit = sales - cost
  const byMethod = orders.reduce((m, o) => ({ ...m, [o.method]: (m[o.method] || 0) + o.total }), {})

  const top = Object.values(
    items.reduce((m, i) => {
      const k = i.productId
      m[k] ??= { name: i.name, qty: 0, amount: 0 }
      m[k].qty += baseQty(i)
      m[k].amount += i.qty * i.price
      return m
    }, {}),
  )
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 10)

  // ยอดรายวัน หรือรายชั่วโมงถ้าดูแค่วันนี้
  const buckets =
    days === 1
      ? Array.from({ length: 24 }, (_, h) => ({ label: `${h}`, from: from + h * 3600000, to: from + (h + 1) * 3600000 }))
      : Array.from({ length: days }, (_, d) => {
          const t = from + d * DAY
          return { label: new Date(t).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }), from: t, to: t + DAY }
        })
  buckets.forEach((b) => (b.total = orders.filter((o) => o.createdAt >= b.from && o.createdAt < b.to).reduce((s, o) => s + o.total, 0)))
  const max = Math.max(1, ...buckets.map((b) => b.total))

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <span aria-hidden>📊</span>
            สรุปยอดขาย
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">ยอดขาย กำไร และสินค้าขายดี ตามช่วงเวลาที่เลือก</p>
        </div>
        <button className="btn-ghost px-3 py-1" disabled={exporting} onClick={doExport}>
          {exporting ? 'กำลังสร้างไฟล์…' : '⬇️ ส่งออก Excel'}
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        {Object.entries(RANGES).map(([key, r]) => (
          <button key={key} className={range === key ? 'btn-primary px-3 py-1' : 'btn-ghost px-3 py-1'} onClick={() => setRange(key)}>
            {r.label}
          </button>
        ))}
        {(range === 'month' || range === 'lastMonth') && <span className="self-center text-sm text-slate-500">{monthLabel(from)}</span>}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="ยอดขาย" value={`฿${baht(sales)}`} accent />
        <Stat label="กำไรขั้นต้น" value={`฿${baht(profit)}`} sub={sales ? `${((profit / sales) * 100).toFixed(1)}%` : ''} />
        <Stat label="จำนวนบิล" value={orders.length} sub={orders.length ? `เฉลี่ย ฿${baht(sales / orders.length)}` : ''} />
        <Stat label="ส่วนลดรวม" value={`฿${baht(discount)}`} sub={pointDiscount ? `จากแต้ม ฿${baht(pointDiscount)}` : ''} />
      </div>

      <div className="card p-4">
        <h2 className="mb-3 font-semibold">{days === 1 ? 'ยอดขายรายชั่วโมง' : 'ยอดขายรายวัน'}</h2>
        <div className="flex h-40 items-end gap-0.5">
          {buckets.map((b, i) => (
            <div key={i} className="group relative flex h-full flex-1 flex-col justify-end">
              <div
                className="rounded-t bg-emerald-500 transition group-hover:bg-emerald-700"
                style={{ height: `${(b.total / max) * 100}%`, minHeight: b.total ? 2 : 0 }}
              />
              <div className="pointer-events-none absolute -top-6 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-slate-800 px-1.5 text-xs text-white group-hover:block">
                {b.label}: ฿{baht(b.total)}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-xs text-slate-400">
          <span>{buckets[0].label}</span>
          <span>{buckets[buckets.length - 1].label}</span>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="card p-4">
          <h2 className="mb-2 font-semibold">สินค้าขายดี</h2>
          <ol className="divide-y divide-slate-100 text-sm">
            {top.map((t, i) => (
              <li key={i} className="flex gap-2 py-1.5">
                <span className="w-5 text-slate-400">{i + 1}.</span>
                <span className="flex-1 truncate">{t.name}</span>
                <span className="text-slate-500">{t.qty} ชิ้น</span>
                <span className="w-24 text-right font-medium">฿{baht(t.amount)}</span>
              </li>
            ))}
            {!top.length && <li className="py-4 text-center text-slate-400">ยังไม่มีการขาย</li>}
          </ol>
        </div>
        <div className="card p-4">
          <h2 className="mb-2 font-semibold">ช่องทางชำระเงิน</h2>
          {[
            ['cash', 'เงินสด'],
            ['promptpay', 'พร้อมเพย์'],
          ].map(([k, label]) => (
            <div key={k} className="mb-2">
              <div className="flex justify-between text-sm">
                <span>{label}</span>
                <span className="font-medium">฿{baht(byMethod[k])}</span>
              </div>
              <div className="h-2 rounded bg-slate-100">
                <div className="h-2 rounded bg-emerald-500" style={{ width: `${sales ? ((byMethod[k] || 0) / sales) * 100 : 0}%` }} />
              </div>
            </div>
          ))}
          {memberSales > 0 && (
            <div className="mt-3 border-t border-slate-100 pt-2 text-sm text-slate-600">
              ยอดจากสมาชิก ฿{baht(memberSales)} ({sales ? Math.round((memberSales / sales) * 100) : 0}%)
            </div>
          )}
        </div>
        {byStaff.length > 1 || (byStaff[0] && byStaff[0].name !== 'ไม่ระบุ') ? (
          <div className="card p-4">
            <h2 className="mb-2 font-semibold">ยอดขายตามพนักงาน</h2>
            <ul className="divide-y divide-slate-100 text-sm">
              {byStaff.map((s) => (
                <li key={s.name} className="flex gap-2 py-1.5">
                  <span className="flex-1">{s.name}</span>
                  <span className="text-slate-500">{s.bills} บิล</span>
                  <span className="w-24 text-right font-medium">฿{baht(s.total)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  )
}

const Stat = ({ label, value, sub, accent }) => (
  <div className="card p-4">
    <div className="text-sm text-slate-500">{label}</div>
    <div className={`text-2xl font-bold ${accent ? 'text-emerald-700' : ''}`}>{value}</div>
    {sub && <div className="text-xs text-slate-400">{sub}</div>}
  </div>
)
