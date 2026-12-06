import { useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { checkout, db, StockError } from '../db/db'
import { baht, toSatang } from '../lib/format'
import { useSettings } from '../hooks/useSettings'
import { isValidPromptPayId } from '../lib/promptpay'
import ProductThumb from '../components/ProductThumb'
import Modal from '../components/Modal'
import PromptPayQR from '../components/PromptPayQR'
import ReceiptModal from '../components/Receipt'
import BarcodeScanner from '../components/BarcodeScanner'

export default function Sale() {
  const [settings] = useSettings()
  const products = useLiveQuery(() => db.products.where('active').equals(1).sortBy('name'), [])
  const categories = useLiveQuery(() => db.categories.orderBy('name').toArray(), [])
  const [cat, setCat] = useState(null)
  const [query, setQuery] = useState('')
  const [cart, setCart] = useState([]) // { productId, name, price, qty }
  const [paying, setPaying] = useState(false)
  const [receiptId, setReceiptId] = useState(null)
  const [cartOpen, setCartOpen] = useState(false) // มือถือ: เปิดตะกร้าเต็มจอ
  const [toast, setToast] = useState('')
  const [scanning, setScanning] = useState(false)
  const searchRef = useRef(null)

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (products || []).filter(
      (p) => (cat == null || p.categoryId === cat) && (!q || p.name.toLowerCase().includes(q) || p.barcode === q),
    )
  }, [products, cat, query])

  const subtotal = cart.reduce((s, l) => s + l.price * l.qty, 0)
  const count = cart.reduce((s, l) => s + l.qty, 0)

  const flash = (msg) => {
    setToast(msg)
    setTimeout(() => setToast(''), 2500)
  }

  const add = (p) => {
    const inCart = cart.find((l) => l.productId === p.id)?.qty || 0
    if (!settings.allowNegativeStock && inCart + 1 > p.stock) return flash(`"${p.name}" เหลือ ${p.stock} ชิ้น`)
    setCart((c) =>
      c.some((l) => l.productId === p.id)
        ? c.map((l) => (l.productId === p.id ? { ...l, qty: l.qty + 1 } : l))
        : [...c, { productId: p.id, name: p.name, price: p.price, qty: 1 }],
    )
  }

  const setQty = (productId, qty) =>
    setCart((c) => (qty <= 0 ? c.filter((l) => l.productId !== productId) : c.map((l) => (l.productId === productId ? { ...l, qty } : l))))

  const findByCode = (code) => products?.find((p) => p.barcode && p.barcode === code.trim())

  // จากกล้อง: เพิ่มลงตะกร้าทันที
  const onScan = (code) => {
    const hit = findByCode(code)
    if (!hit) return flash(`ไม่พบสินค้าบาร์โค้ด ${code}`)
    if (!hit.active) return flash(`"${hit.name}" ถูกซ่อนจากหน้าขาย`)
    add(hit)
    flash(`+ ${hit.name}`)
  }

  // เครื่องสแกนบาร์โค้ดแบบ USB จะพิมพ์รหัสแล้วกด Enter
  const onSearchKey = (e) => {
    if (e.key !== 'Enter') return
    const hit = findByCode(query)
    if (hit) {
      add(hit)
      setQuery('')
    } else if (visible.length === 1) {
      add(visible[0])
      setQuery('')
    }
  }

  const done = (orderId) => {
    setCart([])
    setPaying(false)
    setCartOpen(false)
    setReceiptId(orderId)
  }

  const cartPanel = (
    <CartPanel cart={cart} subtotal={subtotal} setQty={setQty} onClear={() => setCart([])} onPay={() => setPaying(true)} />
  )

  return (
    <div className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col">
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
                onClick={() => add(p)}
                className={`card flex flex-col items-center gap-1 p-3 text-center transition hover:border-emerald-400 active:scale-95 ${
                  out && !settings.allowNegativeStock ? 'opacity-40' : ''
                }`}
              >
                <ProductThumb product={p} />
                <div className="line-clamp-2 text-sm font-medium">{p.name}</div>
                <div className="font-semibold text-emerald-700">฿{baht(p.price)}</div>
                <div className={`text-xs ${p.stock <= (p.lowStock || 0) ? 'text-rose-600' : 'text-slate-400'}`}>
                  เหลือ {p.stock}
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
          <span>🛒 {count} ชิ้น</span>
          <span className="text-lg font-bold">฿{baht(subtotal)}</span>
        </button>
      )}
      {cartOpen && (
        <Modal title="ตะกร้า" onClose={() => setCartOpen(false)}>
          <div className="flex h-[65vh] flex-col">{cartPanel}</div>
        </Modal>
      )}

      {paying && (
        <PayModal subtotal={subtotal} cart={cart} settings={settings} onClose={() => setPaying(false)} onDone={done} />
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

function CartPanel({ cart, subtotal, setQty, onClear, onPay }) {
  return (
    <>
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="font-semibold">ตะกร้า</h2>
        {cart.length > 0 && (
          <button className="text-sm text-rose-600" onClick={onClear}>
            ล้าง
          </button>
        )}
      </div>
      <ul className="flex-1 divide-y divide-slate-100 overflow-auto px-4">
        {cart.length === 0 && <li className="py-10 text-center text-slate-400">แตะสินค้าเพื่อเพิ่มลงตะกร้า</li>}
        {cart.map((l) => (
          <li key={l.productId} className="flex items-center gap-2 py-2">
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm">{l.name}</div>
              <div className="text-xs text-slate-500">฿{baht(l.price)}</div>
            </div>
            <div className="flex items-center gap-1">
              <button className="h-8 w-8 rounded-lg bg-slate-100" onClick={() => setQty(l.productId, l.qty - 1)} aria-label="ลด">
                −
              </button>
              <span className="w-7 text-center">{l.qty}</span>
              <button className="h-8 w-8 rounded-lg bg-slate-100" onClick={() => setQty(l.productId, l.qty + 1)} aria-label="เพิ่ม">
                +
              </button>
            </div>
            <div className="w-20 text-right text-sm font-medium">{baht(l.price * l.qty)}</div>
          </li>
        ))}
      </ul>
      <div className="border-t border-slate-200 p-4">
        <div className="mb-3 flex justify-between text-lg">
          <span>รวม</span>
          <span className="font-bold">฿{baht(subtotal)}</span>
        </div>
        <button className="btn-primary w-full py-3 text-lg" disabled={!cart.length} onClick={onPay}>
          ชำระเงิน
        </button>
      </div>
    </>
  )
}

function PayModal({ subtotal, cart, settings, onClose, onDone }) {
  const [method, setMethod] = useState('cash')
  const [discountText, setDiscountText] = useState('')
  const [paidText, setPaidText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const discount = Math.min(toSatang(discountText), subtotal)
  const total = subtotal - discount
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

        <div className="rounded-xl bg-slate-50 p-3 text-center">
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
