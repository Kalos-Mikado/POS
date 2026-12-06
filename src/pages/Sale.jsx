import { useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { baseQty, checkout, db, pointsFor, StockError } from '../db/db'
import { computePromos } from '../lib/promotions'
import { useCurrentShift } from '../lib/shifts'
import { baht, toSatang } from '../lib/format'
import { useSettings } from '../hooks/useSettings'
import { isValidPromptPayId } from '../lib/promptpay'
import ProductThumb from '../components/ProductThumb'
import Modal from '../components/Modal'
import PromptPayQR from '../components/PromptPayQR'
import ReceiptModal from '../components/Receipt'
import BarcodeScanner from '../components/BarcodeScanner'
import CustomerPicker from '../components/CustomerPicker'
import { useStaff } from '../hooks/useStaff'
import { dateTime } from '../lib/format'

export default function Sale() {
  const [settings] = useSettings()
  const products = useLiveQuery(() => db.products.where('active').equals(1).sortBy('name'), [])
  const categories = useLiveQuery(() => db.categories.orderBy('name').toArray(), [])
  const [cat, setCat] = useState(null)
  const [query, setQuery] = useState('')
  const [cart, setCart] = useState([]) // { key, productId, unitIdx, unitName, unitQty, name, price, qty }
  const [unitPick, setUnitPick] = useState(null) // สินค้าที่มีหลายหน่วย รอเลือกหน่วย
  const [paying, setPaying] = useState(false)
  const [receiptId, setReceiptId] = useState(null)
  const [cartOpen, setCartOpen] = useState(false) // มือถือ: เปิดตะกร้าเต็มจอ
  const [toast, setToast] = useState('')
  const [scanning, setScanning] = useState(false)
  const [customerId, setCustomerId] = useState(null)
  const [picking, setPicking] = useState(false)
  const [heldOpen, setHeldOpen] = useState(false)
  const searchRef = useRef(null)
  const staff = useStaff()
  const customer = useLiveQuery(() => (customerId ? db.customers.get(customerId) : null), [customerId])
  const heldCount = useLiveQuery(() => db.heldBills.count(), []) || 0
  const promotions = useLiveQuery(() => db.promotions.where('active').equals(1).toArray(), [])
  const shift = useCurrentShift()
  const needShift = settings.shiftRequired && shift === null

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (products || []).filter(
      (p) =>
        (cat == null || p.categoryId === cat) &&
        (!q || p.name.toLowerCase().includes(q) || p.barcode === q || p.unitBarcodes?.includes(q)),
    )
  }, [products, cat, query])

  const subtotal = cart.reduce((s, l) => s + l.price * l.qty, 0)
  const count = cart.reduce((s, l) => s + l.qty, 0)
  const productInfo = useMemo(() => new Map((products || []).map((p) => [p.id, p])), [products])
  const promos = useMemo(() => computePromos(cart, promotions, productInfo), [cart, promotions, productInfo])
  const promoTotal = promos.reduce((s, p) => s + p.amount, 0)

  const flash = (msg) => {
    setToast(msg)
    setTimeout(() => setToast(''), 2500)
  }

  const unitOf = (p, unitIdx) => (unitIdx == null ? null : p.units?.[unitIdx])
  const lineName = (p, u) => (u ? `${p.name} (${u.name})` : p.name)

  /** เพิ่มลงตะกร้า: unitIdx = null คือหน่วยหลัก, ตัวเลข = แพ็ค/ลังตามลำดับ */
  const add = (p, unitIdx = null) => {
    if (needShift) return flash('ต้องเปิดกะก่อนเริ่มขาย')
    const u = unitOf(p, unitIdx)
    const per = u?.qty || 1
    const used = cart.filter((l) => l.productId === p.id).reduce((s, l) => s + baseQty(l), 0)
    if (!settings.allowNegativeStock && used + per > p.stock) return flash(`"${p.name}" เหลือ ${p.stock} ${p.unit || 'ชิ้น'}`)
    const key = `${p.id}:${unitIdx ?? ''}`
    setCart((c) =>
      c.some((l) => l.key === key)
        ? c.map((l) => (l.key === key ? { ...l, qty: l.qty + 1 } : l))
        : [...c, { key, productId: p.id, unitIdx, unitName: u?.name || null, unitQty: per, name: lineName(p, u), price: u ? u.price : p.price, qty: 1 }],
    )
    return true
  }

  // แตะสินค้าที่มีหลายหน่วย → ถามว่าขายหน่วยไหน
  const tap = (p) => (p.units?.length ? setUnitPick(p) : add(p))

  const setQty = (key, qty) => setCart((c) => (qty <= 0 ? c.filter((l) => l.key !== key) : c.map((l) => (l.key === key ? { ...l, qty } : l))))

  /** หาสินค้าจากบาร์โค้ด (บาร์โค้ดหลัก หรือบาร์โค้ดของแพ็ค/ลัง) */
  const findByCode = (raw) => {
    const code = raw.trim()
    if (!code) return null
    for (const p of products || []) {
      if (p.barcode === code) return { p, unitIdx: null }
      const i = (p.units || []).findIndex((u) => u.barcode === code)
      if (i >= 0) return { p, unitIdx: i }
    }
    return null
  }

  // จากกล้อง: เพิ่มลงตะกร้าทันที
  const onScan = (code) => {
    const hit = findByCode(code)
    if (!hit) return flash(`ไม่พบสินค้าบาร์โค้ด ${code}`)
    if (add(hit.p, hit.unitIdx)) flash(`+ ${lineName(hit.p, unitOf(hit.p, hit.unitIdx))}`)
  }

  // เครื่องสแกนบาร์โค้ดแบบ USB จะพิมพ์รหัสแล้วกด Enter
  const onSearchKey = (e) => {
    if (e.key !== 'Enter') return
    const hit = findByCode(query)
    if (hit) {
      add(hit.p, hit.unitIdx)
      setQuery('')
    } else if (visible.length === 1) {
      tap(visible[0])
      setQuery('')
    }
  }

  // พักบิล: เก็บตะกร้า (และลูกค้า) ไว้ แล้วเริ่มบิลใหม่
  const hold = async (name) => {
    if (!cart.length) return
    await db.heldBills.add({
      createdAt: Date.now(),
      name: name?.trim() || '',
      cart,
      customerId: customer?.id ?? null,
      customerName: customer?.name ?? null,
      staffName: staff.current?.name ?? null,
    })
    setCart([])
    setCustomerId(null)
    setCartOpen(false)
    flash('พักบิลแล้ว')
  }

  const resume = async (bill) => {
    // ตะกร้าปัจจุบันไม่ว่าง: พักไว้ให้อัตโนมัติ ไม่ให้ของหาย
    if (cart.length) await hold('พักอัตโนมัติ')
    // ใช้ราคา/ชื่อล่าสุดของสินค้า และตัดสินค้าที่ถูกลบไปแล้วออก
    const fresh = await db.products.bulkGet(bill.cart.map((l) => l.productId))
    const next = bill.cart
      .map((l, i) => {
        const p = fresh[i]
        if (!p) return null
        const u = unitOf(p, l.unitIdx ?? null)
        if (l.unitIdx != null && !u) return null
        return { ...l, key: l.key || `${p.id}:`, unitQty: u?.qty || 1, name: lineName(p, u), price: u ? u.price : p.price }
      })
      .filter(Boolean)
    await db.heldBills.delete(bill.id)
    setCart(next)
    setCustomerId(bill.customerId || null)
    setHeldOpen(false)
    if (next.length < bill.cart.length) flash('สินค้าบางรายการถูกลบไปแล้ว จึงไม่ได้ดึงกลับมา')
  }

  const done = (orderId) => {
    setCart([])
    setCustomerId(null)
    setPaying(false)
    setCartOpen(false)
    setReceiptId(orderId)
  }

  const cartPanel = (
    <CartPanel
      cart={cart}
      subtotal={subtotal}
      promos={promos}
      promoTotal={promoTotal}
      setQty={setQty}
      onClear={() => {
        setCart([])
        setCustomerId(null)
      }}
      onPay={() => setPaying(true)}
      customer={customer}
      onPickCustomer={() => setPicking(true)}
      onClearCustomer={() => setCustomerId(null)}
      onHold={() => hold(prompt('ตั้งชื่อบิลที่พัก (เช่น ชื่อลูกค้า / โต๊ะ) เว้นว่างได้') ?? null)}
      heldCount={heldCount}
      onShowHeld={() => setHeldOpen(true)}
    />
  )

  return (
    <div className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col">
        {needShift && (
          <div className="flex items-center gap-2 bg-amber-100 px-3 py-2 text-sm text-amber-900">
            <span className="flex-1">💰 ต้องเปิดกะก่อนเริ่มขาย</span>
            <Link to="/shifts" className="btn-primary px-3 py-1 text-sm">
              เปิดกะ
            </Link>
          </div>
        )}
        <div className="space-y-2 border-b border-slate-200 bg-white p-3">
          <div className="flex gap-2">
            <input
              ref={searchRef}
              className="input"
              placeholder="🔍 ค้นหาชื่อ หรือสแกนบาร์โค้ดแล้วกด Enter"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onSearchKey}
            />
            <button className="btn-ghost shrink-0 px-3" onClick={() => setScanning(true)} aria-label="สแกนด้วยกล้อง" title="สแกนด้วยกล้อง">
              📷
            </button>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            <Chip active={cat == null} onClick={() => setCat(null)}>
              ทั้งหมด
            </Chip>
            {categories?.map((c) => (
              <Chip key={c.id} active={cat === c.id} onClick={() => setCat(c.id)}>
                {c.name}
              </Chip>
            ))}
          </div>
        </div>

        <div className="grid flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-3 overflow-auto p-3 pb-24 lg:pb-3">
          {visible.map((p) => {
            const out = p.stock <= 0
            return (
              <button
                key={p.id}
                onClick={() => tap(p)}
                className={`card flex flex-col items-center gap-1 p-3 text-center transition hover:border-emerald-400 active:scale-95 ${
                  out && !settings.allowNegativeStock ? 'opacity-40' : ''
                }`}
              >
                <ProductThumb product={p} />
                <div className="line-clamp-2 text-sm font-medium">{p.name}</div>
                <div className="font-semibold text-emerald-700">฿{baht(p.price)}</div>
                <div className={`text-xs ${p.stock <= (p.lowStock || 0) ? 'text-rose-600' : 'text-slate-400'}`}>
                  เหลือ {p.stock} {p.unit || ''}
                  {p.units?.length ? <span className="ml-1 rounded bg-sky-50 px-1 text-sky-700">+{p.units.length} หน่วย</span> : null}
                </div>
              </button>
            )
          })}
          {products && visible.length === 0 && <p className="col-span-full py-10 text-center text-slate-400">ไม่พบสินค้า</p>}
        </div>
      </section>

      {/* จอใหญ่: ตะกร้าอยู่ด้านขวา */}
      <aside className="hidden w-80 shrink-0 border-l border-slate-200 bg-white lg:flex lg:flex-col xl:w-96">{cartPanel}</aside>

      {/* มือถือ: แถบยอดรวมด้านล่าง */}
      {count > 0 && (
        <button
          className="fixed inset-x-3 bottom-20 z-20 flex items-center justify-between rounded-xl bg-emerald-600 px-4 py-3 text-white shadow-lg md:bottom-4 md:left-28 lg:hidden"
          onClick={() => setCartOpen(true)}
        >
          <span>🛒 {cart.length} รายการ</span>
          <span className="text-lg font-bold">฿{baht(subtotal - promoTotal)}</span>
        </button>
      )}
      {/* มือถือ: ตะกร้าว่างแต่มีบิลที่พัก */}
      {count === 0 && heldCount > 0 && (
        <button
          className="fixed bottom-20 right-3 z-20 rounded-full bg-amber-500 px-4 py-2 text-sm text-white shadow-lg md:bottom-4 lg:hidden"
          onClick={() => setHeldOpen(true)}
        >
          📋 บิลที่พัก ({heldCount})
        </button>
      )}
      {cartOpen && (
        <Modal title="ตะกร้า" onClose={() => setCartOpen(false)}>
          <div className="flex h-[65vh] flex-col">{cartPanel}</div>
        </Modal>
      )}

      {paying && (
        <PayModal
          subtotal={subtotal}
          cart={cart}
          promos={promos}
          shiftId={shift?.id ?? null}
          settings={settings}
          staff={staff.current}
          customer={customer}
          onClose={() => setPaying(false)}
          onDone={done}
        />
      )}
      {receiptId && (
        <ReceiptModal
          orderId={receiptId}
          onClose={() => {
            setReceiptId(null)
            searchRef.current?.focus()
          }}
          extraActions={
            <button className="btn-ghost" onClick={() => setReceiptId(null)}>
              ขายต่อ
            </button>
          }
        />
      )}
      {picking && (
        <CustomerPicker
          onPick={(c) => {
            setCustomerId(c.id)
            setPicking(false)
          }}
          onClose={() => setPicking(false)}
        />
      )}
      {unitPick && (
        <Modal title={`ขาย "${unitPick.name}" เป็น`} onClose={() => setUnitPick(null)}>
          <div className="grid gap-2">
            {[null, ...unitPick.units.map((_, i) => i)].map((i) => {
              const u = unitOf(unitPick, i)
              return (
                <button
                  key={i ?? 'base'}
                  className="btn-ghost justify-between py-3 text-left"
                  onClick={() => {
                    add(unitPick, i)
                    setUnitPick(null)
                  }}
                >
                  <span>
                    {u ? u.name : unitPick.unit || 'ชิ้น'}
                    {u && <span className="ml-1 text-xs text-slate-500">({u.qty} {unitPick.unit || 'ชิ้น'})</span>}
                  </span>
                  <span className="font-semibold text-emerald-700">฿{baht(u ? u.price : unitPick.price)}</span>
                </button>
              )
            })}
          </div>
        </Modal>
      )}
      {heldOpen && <HeldBills onResume={resume} onClose={() => setHeldOpen(false)} />}
      {scanning && <BarcodeScanner continuous title="สแกนสินค้าลงตะกร้า" onDetected={onScan} onClose={() => setScanning(false)} />}
      {toast && (
        <div className="fixed left-1/2 top-4 z-[60] -translate-x-1/2 rounded-lg bg-slate-800 px-4 py-2 text-sm text-white shadow-lg">{toast}</div>
      )}
    </div>
  )
}

const Chip = ({ active, ...props }) => (
  <button
    {...props}
    className={`shrink-0 rounded-full px-3 py-1 text-sm ${active ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'}`}
  />
)

function CartPanel({ cart, subtotal, promos, promoTotal, setQty, onClear, onPay, customer, onPickCustomer, onClearCustomer, onHold, heldCount, onShowHeld }) {
  return (
    <>
      <div className="flex items-center gap-2 px-4 py-3">
        <h2 className="mr-auto font-semibold">ตะกร้า</h2>
        <button className="rounded-lg bg-amber-50 px-2 py-1 text-sm text-amber-700 disabled:opacity-40" onClick={onShowHeld} disabled={!heldCount}>
          📋 บิลที่พัก ({heldCount})
        </button>
        {cart.length > 0 && (
          <button className="text-sm text-rose-600" onClick={onClear}>
            ล้าง
          </button>
        )}
      </div>
      <div className="px-4 pb-2">
        {customer ? (
          <div className="flex items-center gap-2 rounded-lg bg-sky-50 px-3 py-2 text-sm">
            <span>👤</span>
            <span className="min-w-0 flex-1 truncate">
              <b>{customer.name}</b> <span className="text-slate-500">{customer.phone}</span>
            </span>
            <span className="font-semibold text-amber-600">{customer.points} แต้ม</span>
            <button className="text-slate-400 hover:text-slate-700" onClick={onClearCustomer} aria-label="นำลูกค้าออก">
              ×
            </button>
          </div>
        ) : (
          <button className="w-full rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-500 hover:bg-slate-50" onClick={onPickCustomer}>
            👤 เลือกลูกค้า / สมาชิก
          </button>
        )}
      </div>
      <ul className="flex-1 divide-y divide-slate-100 overflow-auto px-4">
        {cart.length === 0 && <li className="py-10 text-center text-slate-400">แตะสินค้าเพื่อเพิ่มลงตะกร้า</li>}
        {cart.map((l) => (
          <li key={l.key || l.productId} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2">
            <div className="w-full text-sm leading-snug">{l.name}</div>
            <div className="flex-1 whitespace-nowrap text-xs text-slate-500">
              ฿{baht(l.price)}
            </div>
            <div className="flex items-center gap-1">
              <button className="h-8 w-8 rounded-lg bg-slate-100" onClick={() => setQty(l.key, l.qty - 1)} aria-label="ลด">
                −
              </button>
              <span className="w-7 text-center">{l.qty}</span>
              <button className="h-8 w-8 rounded-lg bg-slate-100" onClick={() => setQty(l.key, l.qty + 1)} aria-label="เพิ่ม">
                +
              </button>
            </div>
            <div className="min-w-16 whitespace-nowrap text-right text-sm font-medium">{baht(l.price * l.qty)}</div>
          </li>
        ))}
      </ul>
      <div className="border-t border-slate-200 p-4">
        {promos.length > 0 && (
          <div className="mb-2 space-y-1 text-sm">
            <div className="flex justify-between text-slate-500">
              <span>ราคาปกติ</span>
              <span>฿{baht(subtotal)}</span>
            </div>
            {promos.map((p) => (
              <div key={p.id} className="flex justify-between text-rose-600">
                <span className="truncate">🎁 {p.name}</span>
                <span className="shrink-0">−฿{baht(p.amount)}</span>
              </div>
            ))}
          </div>
        )}
        <div className="mb-3 flex justify-between text-lg">
          <span>รวม</span>
          <span className="font-bold">฿{baht(subtotal - promoTotal)}</span>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost py-3" disabled={!cart.length} onClick={onHold}>
            ⏸ พักบิล
          </button>
          <button className="btn-primary flex-1 py-3 text-lg" disabled={!cart.length} onClick={onPay}>
            ชำระเงิน
          </button>
        </div>
      </div>
    </>
  )
}

function HeldBills({ onResume, onClose }) {
  const bills = useLiveQuery(() => db.heldBills.orderBy('createdAt').reverse().toArray(), [])
  return (
    <Modal title="บิลที่พักไว้" onClose={onClose}>
      <ul className="divide-y divide-slate-100">
        {bills?.map((b) => {
          const total = b.cart.reduce((s, l) => s + l.price * l.qty, 0)
          const count = b.cart.reduce((s, l) => s + l.qty, 0)
          return (
            <li key={b.id} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{b.name || b.customerName || `บิลพัก #${b.id}`}</div>
                <div className="text-xs text-slate-500">
                  {dateTime(b.createdAt)} · {count} ชิ้น{b.staffName ? ` · ${b.staffName}` : ''}
                </div>
                <div className="truncate text-xs text-slate-400">{b.cart.map((l) => `${l.name} x${l.qty}`).join(', ')}</div>
              </div>
              <div className="text-right font-semibold">฿{baht(total)}</div>
              <button className="btn-primary px-3 py-1" onClick={() => onResume(b)}>
                เรียกคืน
              </button>
              <button
                className="px-1 text-slate-400 hover:text-rose-600"
                aria-label="ลบบิลที่พัก"
                onClick={async () => confirm('ลบบิลที่พักนี้?') && (await db.heldBills.delete(b.id))}
              >
                🗑
              </button>
            </li>
          )
        })}
        {bills?.length === 0 && <li className="py-8 text-center text-slate-400">ไม่มีบิลที่พักไว้</li>}
      </ul>
    </Modal>
  )
}

function PayModal({ subtotal: gross, cart, promos, shiftId, settings, staff, customer, onClose, onDone }) {
  // ยอดหลังหักโปรโมชั่นแล้ว (ส่วนลด/แต้มคิดจากยอดนี้)
  const subtotal = gross - promos.reduce((s, p) => s + p.amount, 0)
  const [method, setMethod] = useState('cash')
  const [discountText, setDiscountText] = useState('')
  const [paidText, setPaidText] = useState('')
  const [pointsText, setPointsText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const discount = Math.min(toSatang(discountText), subtotal)
  const usePoints = settings.pointsEnabled && customer
  const redeemValue = settings.pointsRedeemValue || 0
  const maxPoints = usePoints && redeemValue > 0 ? Math.min(customer.points, Math.floor((subtotal - discount) / redeemValue)) : 0
  const redeem = Math.max(0, Math.min(parseInt(pointsText) || 0, maxPoints))
  const total = subtotal - discount - redeem * redeemValue
  const earn = usePoints ? pointsFor(total, settings.pointsEarnPer) : 0
  const paid = method === 'cash' ? toSatang(paidText) : total
  const change = paid - total
  const ppReady = isValidPromptPayId(settings.promptPayId)
  // ปุ่มรับเงินด่วน: พอดี + ธนบัตรที่ใกล้ที่สุด
  const quick = [...new Set([total, ...[2000, 5000, 10000, 50000, 100000].filter((b) => b > total)])].slice(0, 5)

  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const id = await checkout({
        cart, discount, paid, method, vatRate: settings.vatRate, allowNegativeStock: settings.allowNegativeStock,
        staff, customerId: customer?.id ?? null, pointsRedeem: redeem, promos, shiftId,
        points: { enabled: settings.pointsEnabled, earnPer: settings.pointsEarnPer, redeemValue },
      })
      onDone(id)
    } catch (e) {
      setError(e instanceof StockError ? e.message : `บันทึกไม่สำเร็จ: ${e.message}`)
      setBusy(false)
    }
  }

  return (
    <Modal title="ชำระเงิน" onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          {[
            ['cash', '💵 เงินสด'],
            ['promptpay', '📱 พร้อมเพย์'],
          ].map(([k, label]) => (
            <button key={k} className={method === k ? 'btn-primary' : 'btn-ghost'} onClick={() => setMethod(k)}>
              {label}
            </button>
          ))}
        </div>

        <div>
          <label className="label">ส่วนลด (บาท)</label>
          <input className="input" inputMode="decimal" value={discountText} onChange={(e) => setDiscountText(e.target.value)} placeholder="0" />
        </div>

        {usePoints && (
          <div className="rounded-lg bg-amber-50 p-3 text-sm">
            <div className="mb-2 flex justify-between">
              <span>
                👤 {customer.name} มี <b>{customer.points}</b> แต้ม
              </span>
              {earn > 0 && <span className="text-amber-700">บิลนี้ได้ +{earn} แต้ม</span>}
            </div>
            {maxPoints > 0 && (
              <div className="flex items-center gap-2">
                <input
                  className="input py-1"
                  inputMode="numeric"
                  placeholder={`ใช้แต้ม (สูงสุด ${maxPoints})`}
                  value={pointsText}
                  onChange={(e) => setPointsText(e.target.value.replace(/\D/g, ''))}
                />
                <button className="btn-ghost shrink-0 px-3 py-1 text-sm" onClick={() => setPointsText(String(maxPoints))}>
                  ใช้ทั้งหมด
                </button>
              </div>
            )}
            {redeem > 0 && <div className="mt-1 text-amber-700">ส่วนลดจากแต้ม −฿{baht(redeem * redeemValue)}</div>}
          </div>
        )}

        <div className="rounded-xl bg-slate-50 p-3 text-center">
          {promos.length > 0 && <div className="text-xs text-rose-600">รวมส่วนลดโปรโมชั่น −฿{baht(gross - subtotal)} แล้ว</div>}
          <div className="text-sm text-slate-500">ยอดที่ต้องชำระ</div>
          <div className="text-3xl font-bold text-emerald-700">฿{baht(total)}</div>
        </div>

        {method === 'cash' ? (
          <div>
            <label className="label">รับเงินมา (บาท)</label>
            <input className="input text-xl" inputMode="decimal" autoFocus value={paidText} onChange={(e) => setPaidText(e.target.value)} />
            <div className="mt-2 flex flex-wrap gap-2">
              {quick.map((v) => (
                <button key={v} className="btn-ghost px-3 py-1 text-sm" onClick={() => setPaidText(String(v / 100))}>
                  {v === total ? 'พอดี' : `฿${v / 100}`}
                </button>
              ))}
            </div>
            {paidText && (
              <div className={`mt-3 text-center text-xl ${change < 0 ? 'text-rose-600' : ''}`}>
                {change < 0 ? `ขาดอีก ฿${baht(-change)}` : `เงินทอน ฿${baht(change)}`}
              </div>
            )}
          </div>
        ) : ppReady ? (
          <div className="text-center">
            <PromptPayQR id={settings.promptPayId} amount={total} />
            <p className="mt-2 text-sm text-slate-500">ให้ลูกค้าสแกนแล้วตรวจสอบยอดเข้าก่อนกดยืนยัน</p>
          </div>
        ) : (
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">ยังไม่ได้ตั้งเบอร์พร้อมเพย์ ไปที่หน้า "ตั้งค่า" ก่อน</p>
        )}

        {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

        <button
          className="btn-primary w-full py-3 text-lg"
          disabled={busy || total < 0 || (method === 'cash' && change < 0) || (method === 'promptpay' && !ppReady)}
          onClick={submit}
        >
          {method === 'cash' ? 'ยืนยันรับเงิน' : 'ได้รับเงินแล้ว'}
        </button>
      </div>
    </Modal>
  )
}
