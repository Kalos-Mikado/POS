import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { baseQty, db, receivePurchase, voidPurchase } from '../db/db'
import { baht, dateTime, startOfDay, toBahtInput, toSatang } from '../lib/format'
import { useStaff } from '../hooks/useStaff'
import Modal from '../components/Modal'
import BarcodeScanner from '../components/BarcodeScanner'
import { logAudit } from '../lib/audit'

const DAY = 86400000
const SALES_WINDOW = 14 // ดูยอดขายย้อนหลังกี่วัน
const COVER_DAYS = 7 // สั่งให้พอขายกี่วัน

export default function Purchases() {
  const [tab, setTab] = useState('list')
  const [draft, setDraft] = useState(null) // { supplierId, lines } สำหรับเปิดหน้ารับของ

  return (
    <div className="mx-auto max-w-5xl space-y-3 p-4 pb-8">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <span aria-hidden>📥</span>
            ซื้อของเข้า
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">บันทึกของที่รับจากซัพพลายเออร์ สต็อกและต้นทุนปรับให้อัตโนมัติ</p>
        </div>
        <button className="btn-primary" onClick={() => setDraft({ supplierId: '', lines: [] })}>
          + รับของเข้า
        </button>
      </div>
      <div className="flex gap-2">
        {[
          ['list', 'ประวัติรับของ'],
          ['reorder', '💡 แนะนำสั่งซื้อ'],
          ['suppliers', 'ซัพพลายเออร์'],
        ].map(([k, label]) => (
          <button key={k} className={tab === k ? 'btn-primary px-3 py-1' : 'btn-ghost px-3 py-1'} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'list' && <PurchaseList />}
      {tab === 'reorder' && <Reorder onCreate={(d) => setDraft(d)} />}
      {tab === 'suppliers' && <Suppliers />}

      {draft && <ReceiveForm draft={draft} onClose={() => setDraft(null)} onSaved={() => (setDraft(null), setTab('list'))} />}
    </div>
  )
}

/* ---------------------------- ประวัติรับของ ---------------------------- */

function PurchaseList() {
  const purchases = useLiveQuery(() => db.purchases.orderBy('createdAt').reverse().limit(200).toArray(), [])
  const [open, setOpen] = useState(null)
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime()
  const monthTotal = (purchases || []).filter((p) => p.status !== 'void' && p.createdAt >= monthStart).reduce((s, p) => s + p.total, 0)

  return (
    <>
      <div className="card flex justify-between p-3 text-sm">
        <span className="text-slate-500">ซื้อเข้าเดือนนี้</span>
        <span className="font-bold">฿{baht(monthTotal)}</span>
      </div>
      <div className="card divide-y divide-slate-100">
        {purchases?.map((p) => (
          <button key={p.id} className="flex w-full items-center gap-3 p-3 text-left hover:bg-slate-50" onClick={() => setOpen(p)}>
            <div className="min-w-0 flex-1">
              <div className="font-medium">
                {p.supplierName || 'ไม่ระบุซัพพลายเออร์'}{' '}
                {p.status === 'void' && <span className="rounded bg-rose-100 px-1.5 text-xs text-rose-700">ยกเลิก</span>}
              </div>
              <div className="truncate text-xs text-slate-500">
                {dateTime(p.createdAt)} · {p.items.length} รายการ · {p.items.map((i) => i.name).join(', ')}
              </div>
            </div>
            <div className={`font-semibold ${p.status === 'void' ? 'text-slate-400 line-through' : ''}`}>฿{baht(p.total)}</div>
          </button>
        ))}
        {purchases?.length === 0 && <p className="p-8 text-center text-slate-400">ยังไม่มีการรับของเข้า</p>}
      </div>
      {open && <PurchaseDetail purchase={open} onClose={() => setOpen(null)} />}
    </>
  )
}

function PurchaseDetail({ purchase: p, onClose }) {
  const live = useLiveQuery(() => db.purchases.get(p.id), [p.id]) || p
  return (
    <Modal title={`ใบรับของ #${p.id}`} onClose={onClose}>
      <div className="mb-3 text-sm text-slate-600">
        <div>ซัพพลายเออร์: {live.supplierName || '–'}</div>
        <div>วันที่: {dateTime(live.createdAt)}</div>
        {live.staffName && <div>ผู้รับ: {live.staffName}</div>}
        {live.note && <div>หมายเหตุ: {live.note}</div>}
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-slate-500">
          <tr>
            <th className="py-1">สินค้า</th>
            <th className="py-1 text-right">จำนวน</th>
            <th className="py-1 text-right">ทุน/หน่วย</th>
            <th className="py-1 text-right">รวม</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {live.items.map((i, k) => (
            <tr key={k}>
              <td className="py-1">{i.name}</td>
              <td className="py-1 text-right">{i.qty}</td>
              <td className="py-1 text-right">{baht(i.cost)}</td>
              <td className="py-1 text-right">{baht(i.cost * i.qty)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex justify-between border-t border-slate-200 pt-2 font-semibold">
        <span>รวม</span>
        <span>฿{baht(live.total)}</span>
      </div>
      {live.status !== 'void' && (
        <button
          className="btn-ghost mt-4 text-rose-600"
          onClick={async () => {
            if (confirm('ยกเลิกใบรับของนี้? สต็อกที่รับเข้าจะถูกหักออก (ต้นทุนเฉลี่ยจะไม่ถูกย้อนกลับ)')) {
              await voidPurchase(p.id)
              logAudit('purchase-void', `ยกเลิกใบรับของ ${p.supplierName || ''} ยอด ฿${baht(p.total)}`)
            }
          }}
        >
          ยกเลิกใบรับของ
        </button>
      )}
    </Modal>
  )
}

/* ---------------------------- ฟอร์มรับของ ---------------------------- */

function ReceiveForm({ draft, onClose, onSaved }) {
  const { current } = useStaff()
  const suppliers = useLiveQuery(() => db.suppliers.orderBy('name').toArray(), [])
  const products = useLiveQuery(() => db.products.orderBy('name').toArray(), [])
  const [supplierId, setSupplierId] = useState(draft.supplierId ?? '')
  // line: { productId, name, qty (text), cost (text บาท) }
  const [lines, setLines] = useState(draft.lines)
  const [q, setQ] = useState('')
  const [note, setNote] = useState('')
  const [updateCost, setUpdateCost] = useState(true)
  const [scanning, setScanning] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const matches = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (!t) return []
    return (products || []).filter((p) => p.name.toLowerCase().includes(t) || p.barcode === t).slice(0, 8)
  }, [q, products])

  const addProduct = (p) => {
    setLines((ls) =>
      ls.some((l) => l.productId === p.id)
        ? ls.map((l) => (l.productId === p.id ? { ...l, qty: String((parseInt(l.qty) || 0) + 1) } : l))
        : [...ls, { productId: p.id, name: p.name, qty: '1', cost: toBahtInput(p.cost) || '0' }],
    )
    setQ('')
  }

  const setLine = (i, patch) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)))
  const parsed = lines.map((l) => ({ productId: l.productId, name: l.name, qty: parseInt(l.qty) || 0, cost: toSatang(l.cost) }))
  const total = parsed.reduce((s, l) => s + l.qty * l.cost, 0)

  const save = async () => {
    const items = parsed.filter((l) => l.qty > 0)
    if (!items.length) return setError('ยังไม่มีสินค้า หรือจำนวนเป็น 0')
    setBusy(true)
    const sup = suppliers?.find((s) => s.id === Number(supplierId))
    try {
      await receivePurchase({ supplierId: sup?.id, supplierName: sup?.name, items, note, staff: current, updateCost })
      onSaved()
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  return (
    <Modal title="รับของเข้า" onClose={onClose} wide>
      <div className="space-y-3">
        <div>
          <span className="label">ซัพพลายเออร์</span>
          <select className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">— ไม่ระบุ —</option>
            {suppliers?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div className="relative">
          <div className="flex gap-2">
            <input
              className="input"
              placeholder="🔍 ค้นหาสินค้าเพื่อเพิ่ม (ชื่อ / บาร์โค้ด)"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && matches[0] && addProduct(matches[0])}
            />
            <button className="btn-ghost shrink-0 px-3" onClick={() => setScanning(true)} aria-label="สแกนด้วยกล้อง">
              📷
            </button>
          </div>
          {matches.length > 0 && (
            <ul className="absolute inset-x-0 top-full z-10 mt-1 max-h-60 overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
              {matches.map((p) => (
                <li key={p.id}>
                  <button className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-emerald-50" onClick={() => addProduct(p)}>
                    <span>{p.name}</span>
                    <span className="text-slate-500">
                      สต็อก {p.stock} · ทุน ฿{baht(p.cost)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500">
              <tr>
                <th className="py-1">สินค้า</th>
                <th className="w-20 py-1">จำนวน</th>
                <th className="w-24 py-1">ทุน/หน่วย</th>
                <th className="w-24 py-1 text-right">รวม</th>
                <th className="w-6"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lines.map((l, i) => (
                <tr key={l.productId}>
                  <td className="py-1 pr-2">{l.name}</td>
                  <td className="py-1 pr-2">
                    <input className="input px-2 py-1" inputMode="numeric" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} />
                  </td>
                  <td className="py-1 pr-2">
                    <input className="input px-2 py-1" inputMode="decimal" value={l.cost} onChange={(e) => setLine(i, { cost: e.target.value })} />
                  </td>
                  <td className="py-1 text-right">{baht(parsed[i].qty * parsed[i].cost)}</td>
                  <td className="py-1 text-right">
                    <button className="text-slate-400 hover:text-rose-600" onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))} aria-label="ลบ">
                      ×
                    </button>
                  </td>
                </tr>
              ))}
              {lines.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-400">
                    ค้นหาหรือสแกนสินค้าเพื่อเพิ่ม
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex justify-between border-t border-slate-200 pt-2 text-lg">
          <span>รวมทั้งหมด</span>
          <span className="font-bold">฿{baht(total)}</span>
        </div>
        <input className="input" placeholder="หมายเหตุ (เช่น เลขที่ใบส่งของ)" value={note} onChange={(e) => setNote(e.target.value)} />
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={updateCost} onChange={(e) => setUpdateCost(e.target.checked)} />
          <span>
            อัปเดตต้นทุนสินค้าเป็น <b>ค่าเฉลี่ยถ่วงน้ำหนัก</b> (รวมของเดิมในสต็อกกับของที่รับเข้าใหม่) เพื่อให้กำไรในรายงานแม่นยำ
          </span>
        </label>
        {error && <p className="rounded-lg bg-rose-50 p-2 text-sm text-rose-700">{error}</p>}
        <button className="btn-primary w-full py-3" disabled={busy || !lines.length} onClick={save}>
          บันทึกรับของเข้า (สต็อกจะเพิ่มทันที)
        </button>
      </div>
      {scanning && (
        <BarcodeScanner
          continuous
          title="สแกนสินค้าที่รับเข้า"
          onDetected={(code) => {
            const p = products?.find((x) => x.barcode === code)
            if (p) addProduct(p)
            else alert(`ไม่พบสินค้าบาร์โค้ด ${code}`)
          }}
          onClose={() => setScanning(false)}
        />
      )}
    </Modal>
  )
}

/* ---------------------------- แนะนำสั่งซื้อ ---------------------------- */

function Reorder({ onCreate }) {
  const [supplierId, setSupplierId] = useState('all')
  const [picked, setPicked] = useState({})
  const suppliers = useLiveQuery(() => db.suppliers.orderBy('name').toArray(), [])

  const rows = useLiveQuery(async () => {
    const from = startOfDay() - (SALES_WINDOW - 1) * DAY
    const orders = await db.orders.where('createdAt').aboveOrEqual(from).filter((o) => o.status === 'paid').toArray()
    const items = await db.orderItems.where('orderId').anyOf(orders.map((o) => o.id)).toArray()
    const sold = {}
    for (const it of items) sold[it.productId] = (sold[it.productId] || 0) + baseQty(it)
    const products = await db.products.where('active').equals(1).toArray()
    return products
      .map((p) => {
        const perDay = (sold[p.id] || 0) / SALES_WINDOW
        const target = Math.ceil(perDay * COVER_DAYS) + (p.lowStock || 0)
        const suggest = Math.max(0, target - p.stock)
        const daysLeft = perDay > 0 ? p.stock / perDay : Infinity
        return { p, perDay, suggest, daysLeft, low: p.stock <= (p.lowStock || 0) }
      })
      .filter((r) => r.low || (r.suggest > 0 && r.daysLeft < COVER_DAYS))
      .sort((a, b) => a.daysLeft - b.daysLeft || a.p.stock - b.p.stock)
  }, [])

  const supName = Object.fromEntries((suppliers || []).map((s) => [s.id, s.name]))
  const list = (rows || []).filter((r) => supplierId === 'all' || String(r.p.supplierId ?? 'none') === supplierId)
  const chosen = list.filter((r) => picked[r.p.id] ?? true)

  return (
    <>
      <p className="text-sm text-slate-600">
        คำนวณจากยอดขายจริง {SALES_WINDOW} วันล่าสุด แนะนำให้สั่งพอขายได้ {COVER_DAYS} วัน บวกจุดเตือนสต็อกของแต่ละสินค้า
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select className="input max-w-xs" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
          <option value="all">ทุกซัพพลายเออร์</option>
          {suppliers?.map((s) => (
            <option key={s.id} value={String(s.id)}>
              {s.name}
            </option>
          ))}
          <option value="none">ไม่ระบุซัพพลายเออร์</option>
        </select>
        <button
          className="btn-primary ml-auto"
          disabled={!chosen.length}
          onClick={() =>
            onCreate({
              supplierId: supplierId !== 'all' && supplierId !== 'none' ? supplierId : '',
              lines: chosen.map((r) => ({
                productId: r.p.id, name: r.p.name, qty: String(Math.max(1, r.suggest)), cost: toBahtInput(r.p.cost) || '0',
              })),
            })
          }
        >
          สร้างใบรับของจากที่เลือก ({chosen.length})
        </button>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="w-8 p-2"></th>
              <th className="p-2">สินค้า</th>
              <th className="p-2">ซัพพลายเออร์</th>
              <th className="p-2 text-right">คงเหลือ</th>
              <th className="p-2 text-right">ขาย/วัน</th>
              <th className="p-2 text-right">พอขายอีก</th>
              <th className="p-2 text-right">แนะนำสั่ง</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((r) => (
              <tr key={r.p.id}>
                <td className="p-2">
                  <input type="checkbox" checked={picked[r.p.id] ?? true} onChange={(e) => setPicked({ ...picked, [r.p.id]: e.target.checked })} />
                </td>
                <td className="p-2">{r.p.name}</td>
                <td className="p-2 text-slate-500">{supName[r.p.supplierId] || '–'}</td>
                <td className={`p-2 text-right ${r.low ? 'font-semibold text-rose-600' : ''}`}>{r.p.stock}</td>
                <td className="p-2 text-right">{r.perDay ? r.perDay.toFixed(1) : '–'}</td>
                <td className="p-2 text-right">{Number.isFinite(r.daysLeft) ? `${Math.floor(r.daysLeft)} วัน` : '–'}</td>
                <td className="p-2 text-right font-semibold text-emerald-700">{Math.max(1, r.suggest)}</td>
              </tr>
            ))}
            {rows && list.length === 0 && (
              <tr>
                <td colSpan={7} className="p-8 text-center text-slate-400">
                  ✅ สต็อกเพียงพอ ยังไม่มีสินค้าที่ต้องสั่ง
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  )
}

/* ---------------------------- ซัพพลายเออร์ ---------------------------- */

function Suppliers() {
  const suppliers = useLiveQuery(() => db.suppliers.orderBy('name').toArray(), [])
  const counts = useLiveQuery(async () => {
    const m = {}
    await db.products.each((p) => p.supplierId && (m[p.supplierId] = (m[p.supplierId] || 0) + 1))
    return m
  }, [])
  const [edit, setEdit] = useState(null)

  return (
    <>
      <button className="btn-ghost" onClick={() => setEdit({ name: '', phone: '', contact: '', note: '' })}>
        + เพิ่มซัพพลายเออร์
      </button>
      <div className="card divide-y divide-slate-100">
        {suppliers?.map((s) => (
          <button key={s.id} className="flex w-full items-center gap-3 p-3 text-left hover:bg-slate-50" onClick={() => setEdit(s)}>
            <div className="min-w-0 flex-1">
              <div className="font-medium">{s.name}</div>
              <div className="text-xs text-slate-500">
                {[s.contact, s.phone].filter(Boolean).join(' · ') || '–'}
              </div>
            </div>
            <span className="text-sm text-slate-500">{counts?.[s.id] || 0} สินค้า</span>
          </button>
        ))}
        {suppliers?.length === 0 && <p className="p-8 text-center text-slate-400">ยังไม่มีซัพพลายเออร์</p>}
      </div>
      {edit && <SupplierForm supplier={edit} onClose={() => setEdit(null)} />}
    </>
  )
}

function SupplierForm({ supplier, onClose }) {
  const [f, setF] = useState({ name: supplier.name, phone: supplier.phone || '', contact: supplier.contact || '', note: supplier.note || '' })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async (e) => {
    e.preventDefault()
    if (!f.name.trim()) return
    const data = { ...f, name: f.name.trim() }
    if (supplier.id) await db.suppliers.update(supplier.id, data)
    else await db.suppliers.add(data)
    onClose()
  }
  const remove = async () => {
    if (!confirm(`ลบ "${supplier.name}"? สินค้าที่ผูกไว้จะกลายเป็น "ไม่ระบุ" ส่วนประวัติรับของยังอยู่`)) return
    await db.transaction('rw', db.suppliers, db.products, async () => {
      await db.products.where({ supplierId: supplier.id }).modify({ supplierId: null })
      await db.suppliers.delete(supplier.id)
    })
    onClose()
  }
  return (
    <Modal title={supplier.id ? 'แก้ไขซัพพลายเออร์' : 'เพิ่มซัพพลายเออร์'} onClose={onClose}>
      <form className="space-y-3" onSubmit={save}>
        <div>
          <span className="label">ชื่อร้าน / บริษัท *</span>
          <input className="input" value={f.name} onChange={set('name')} autoFocus />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <span className="label">ผู้ติดต่อ</span>
            <input className="input" value={f.contact} onChange={set('contact')} />
          </div>
          <div>
            <span className="label">เบอร์โทร</span>
            <input className="input" inputMode="tel" value={f.phone} onChange={set('phone')} />
          </div>
        </div>
        <div>
          <span className="label">หมายเหตุ (วันส่งของ, เงื่อนไขชำระเงิน ฯลฯ)</span>
          <input className="input" value={f.note} onChange={set('note')} />
        </div>
        <div className="flex gap-2">
          {supplier.id && (
            <button type="button" className="btn-ghost text-rose-600" onClick={remove}>
              ลบ
            </button>
          )}
          <button className="btn-primary ml-auto">บันทึก</button>
        </div>
      </form>
    </Modal>
  )
}
