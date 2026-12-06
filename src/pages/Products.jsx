import { shortId } from '../cloud/ids'
import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { adjustStock, db } from '../db/db'
import { baht, dateTime, toBahtInput, toSatang } from '../lib/format'
import Modal from '../components/Modal'
import ProductThumb, { shrinkImage } from '../components/ProductThumb'
import BarcodeScanner from '../components/BarcodeScanner'
import ImportProducts from '../components/ImportProducts'
import { exportProducts } from '../lib/excel'
import { logAudit } from '../lib/audit'
import PageHeader, { Empty } from '../components/PageHeader'

const REASON = {
  sale: 'ขาย', void: 'ยกเลิกบิล', restock: 'รับของเข้า', adjust: 'ปรับยอด', initial: 'ยอดเริ่มต้น', import: 'นำเข้าจากไฟล์', opening: 'ยอดยกมา',
  purchase: 'ซื้อเข้า', 'purchase-void': 'ยกเลิกใบรับของ',
}

export default function Products() {
  const products = useLiveQuery(() => db.products.orderBy('name').toArray(), [])
  const categories = useLiveQuery(() => db.categories.orderBy('name').toArray(), [])
  const [query, setQuery] = useState('')
  const [lowOnly, setLowOnly] = useState(false)
  const [editing, setEditing] = useState(null) // product | {} สำหรับเพิ่มใหม่
  const [stockOf, setStockOf] = useState(null)
  const [catsOpen, setCatsOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [scanAdd, setScanAdd] = useState(false)
  const [found, setFound] = useState(null) // สินค้าที่สแกนเจอว่ามีอยู่แล้ว
  const [more, setMore] = useState(false)

  // สแกนเพื่อเพิ่มสินค้า: ของใหม่ -> เปิดฟอร์มพร้อมบาร์โค้ด / มีแล้ว -> ถามว่าจะทำอะไรกับตัวเดิม
  const onScanAdd = async (code) => {
    setScanAdd(false)
    const existing = (await db.products.where('barcode').equals(code).first()) || (await db.products.where('unitBarcodes').equals(code).first())
    if (existing) setFound(existing)
    else setEditing({ barcode: code })
  }

  const doExport = async () => {
    setExporting(true)
    try {
      await exportProducts()
    } catch (e) {
      alert(`ส่งออกไม่สำเร็จ: ${e.message}`)
    }
    setExporting(false)
  }

  const catName = useMemo(() => Object.fromEntries((categories || []).map((c) => [c.id, c.name])), [categories])
  const lowCount = (products || []).filter((p) => p.active && p.stock <= (p.lowStock || 0)).length
  const list = (products || []).filter((p) => {
    const q = query.trim().toLowerCase()
    if (q && !p.name.toLowerCase().includes(q) && p.barcode !== q) return false
    if (lowOnly && !(p.active && p.stock <= (p.lowStock || 0))) return false
    return true
  })

  return (
    <div className="mx-auto max-w-5xl space-y-3 p-4 pb-8">
      <PageHeader icon="📦" title="สินค้าและสต็อก" desc="แตะ “สต็อก” เพื่อรับของเข้าหรือนับสต็อก · แตะ “แก้ไข” เพื่อเปลี่ยนราคา รูป หน่วยขาย">
        <button className="btn-ghost" onClick={() => setScanAdd(true)}>
          📷 สแกนเพิ่ม
        </button>
        <button className="btn-primary" onClick={() => setEditing({})}>
          + เพิ่มสินค้า
        </button>
        <div className="relative">
          <button className="btn-ghost px-3" onClick={() => setMore(!more)} aria-label="เมนูเพิ่มเติม">
            ⋯
          </button>
          {more && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMore(false)} />
              <div className="absolute right-0 z-40 mt-1 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white text-sm shadow-lg" onClick={() => setMore(false)}>
                <Link to="/purchases" className="block px-4 py-2.5 hover:bg-slate-50">
                  📥 ซื้อเข้า / รับของจากซัพพลายเออร์
                </Link>
                <button className="block w-full px-4 py-2.5 text-left hover:bg-slate-50" onClick={() => setCatsOpen(true)}>
                  🗂️ จัดการหมวดหมู่
                </button>
                <button className="block w-full px-4 py-2.5 text-left hover:bg-slate-50" onClick={() => setImportOpen(true)}>
                  ⬆️ นำเข้าจาก Excel / CSV
                </button>
                <button className="block w-full px-4 py-2.5 text-left hover:bg-slate-50" disabled={exporting} onClick={doExport}>
                  ⬇️ ส่งออกรายการเป็น Excel
                </button>
              </div>
            </>
          )}
        </div>
      </PageHeader>

      <div className="flex flex-wrap gap-2">
        <input className="input max-w-xs" placeholder="ค้นหาชื่อ / บาร์โค้ด" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className={lowOnly ? 'btn-danger' : 'btn-ghost'} onClick={() => setLowOnly(!lowOnly)}>
          ⚠️ ใกล้หมด ({lowCount})
        </button>
      </div>

      <div className="card divide-y divide-slate-100">
        {list.map((p) => {
          const low = p.stock <= (p.lowStock || 0)
          return (
            <div key={p.id} className={`flex items-center gap-3 p-3 ${p.active ? '' : 'opacity-50'}`}>
              <ProductThumb product={p} className="h-12 w-12" />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">
                  {p.name} {!p.active && <span className="text-xs text-slate-500">(ซ่อน)</span>}
                </div>
                <div className="text-xs text-slate-500">
                  {catName[p.categoryId] || 'ไม่มีหมวด'} · ทุน ฿{baht(p.cost)} {p.barcode && `· ${p.barcode}`}
                </div>
                {p.units?.length > 0 && (
                  <div className="truncate text-xs text-sky-700">
                    {p.units.map((u) => `${u.name} (${u.qty}) ฿${baht(u.price)}`).join(' · ')}
                  </div>
                )}
              </div>
              <div className="text-right">
                <div className="font-semibold">฿{baht(p.price)}</div>
                <button
                  className={`text-sm underline-offset-2 hover:underline ${low ? 'font-semibold text-rose-600' : 'text-slate-500'}`}
                  onClick={() => setStockOf(p)}
                >
                  สต็อก {p.stock} {p.unit || ''}
                </button>
              </div>
              <button className="btn-ghost px-3" onClick={() => setEditing(p)}>
                แก้ไข
              </button>
            </div>
          )
        })}
        {products && list.length === 0 && (
          <Empty icon="📦" title={products.length ? 'ไม่พบสินค้าที่ค้นหา' : 'ยังไม่มีสินค้า'} hint={products.length ? 'ลองคำค้นอื่น หรือปิดตัวกรอง “ใกล้หมด”' : 'กด “+ เพิ่มสินค้า” หรือนำเข้าจาก Excel'} />
        )}
      </div>

      {editing && (
        <ProductForm
          key={editing.id ?? `new-${editing.barcode ?? ''}`}
          product={editing}
          categories={categories || []}
          onClose={() => setEditing(null)}
          onOpenProduct={(p) => setEditing(p)}
          onStock={(p) => {
            setEditing(null)
            setStockOf(p)
          }}
        />
      )}
      {scanAdd && <BarcodeScanner title="สแกนบาร์โค้ดสินค้าที่จะเพิ่ม" onDetected={onScanAdd} onClose={() => setScanAdd(false)} />}
      {found && (
        <Modal title="มีสินค้านี้อยู่แล้ว" onClose={() => setFound(null)}>
          <ExistingProduct product={found} />
          <div className="mt-4 grid gap-2">
            <button
              className="btn-primary"
              onClick={() => {
                setStockOf(found)
                setFound(null)
              }}
            >
              📦 เพิ่มสต็อก / รับของเข้า
            </button>
            <button
              className="btn-ghost"
              onClick={() => {
                setEditing(found)
                setFound(null)
              }}
            >
              ✏️ แก้ไขข้อมูลสินค้า
            </button>
          </div>
        </Modal>
      )}
      {stockOf && <StockModal productId={stockOf.id} onClose={() => setStockOf(null)} />}
      {catsOpen && <CategoryModal categories={categories || []} onClose={() => setCatsOpen(false)} />}
      {importOpen && <ImportProducts onClose={() => setImportOpen(false)} />}
    </div>
  )
}

function ExistingProduct({ product: p }) {
  return (
    <div className="flex items-center gap-3 rounded-lg bg-slate-50 p-3">
      <ProductThumb product={p} className="h-12 w-12" />
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">
          {p.name} {!p.active && <span className="text-xs text-slate-500">(ซ่อนจากหน้าขาย)</span>}
        </div>
        <div className="text-xs text-slate-500">
          บาร์โค้ด {p.barcode} · ราคา ฿{baht(p.price)} · สต็อก {p.stock}
        </div>
      </div>
    </div>
  )
}

function ProductForm({ product, categories, onClose, onOpenProduct, onStock }) {
  const suppliers = useLiveQuery(() => db.suppliers.orderBy('name').toArray(), [])
  const isNew = !product.id
  const [f, setF] = useState({
    name: product.name || '',
    categoryId: product.categoryId ?? '',
    supplierId: product.supplierId ?? '',
    price: toBahtInput(product.price),
    cost: toBahtInput(product.cost),
    stock: isNew ? '' : String(product.stock),
    lowStock: String(product.lowStock ?? 5),
    barcode: product.barcode || '',
    active: product.active ?? 1,
    image: product.image,
    unit: product.unit || 'ชิ้น',
    units: (product.units || []).map((u) => ({ name: u.name, qty: String(u.qty), price: toBahtInput(u.price), barcode: u.barcode || '' })),
  })
  const [error, setError] = useState('')
  const [scanning, setScanning] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })

  // ตรวจบาร์โค้ดซ้ำทันทีที่สแกน/พิมพ์ ไม่ต้องรอกดบันทึก
  const code = f.barcode.trim()
  const duplicate = useLiveQuery(
    async () => {
      if (!code) return null
      const p = (await db.products.where('barcode').equals(code).first()) || (await db.products.where('unitBarcodes').equals(code).first())
      return p && p.id !== product.id ? p : null
    },
    [code, product.id],
  )

  const setUnit = (i, patch) => setF({ ...f, units: f.units.map((u, j) => (j === i ? { ...u, ...patch } : u)) })

  const save = async (e) => {
    e.preventDefault()
    if (duplicate) return setError(`บาร์โค้ดนี้เป็นของ "${duplicate.name}" อยู่แล้ว`)
    if (!f.name.trim()) return setError('กรุณาใส่ชื่อสินค้า')
    const units = []
    for (const u of f.units) {
      if (!u.name.trim() && !u.qty && !u.price) continue
      const qty = parseInt(u.qty)
      if (!u.name.trim()) return setError('ใส่ชื่อหน่วยขาย เช่น แพ็ค / ลัง')
      if (!(qty >= 2)) return setError(`"${u.name}" ต้องมีจำนวนอย่างน้อย 2 ${f.unit || 'ชิ้น'}`)
      units.push({ name: u.name.trim(), qty, price: toSatang(u.price), barcode: u.barcode.trim() || undefined })
    }
    // บาร์โค้ดของทุกหน่วยต้องไม่ซ้ำกันเอง และไม่ซ้ำกับสินค้าอื่น
    const codes = [f.barcode.trim(), ...units.map((u) => u.barcode)].filter(Boolean)
    if (new Set(codes).size !== codes.length) return setError('บาร์โค้ดของแต่ละหน่วยต้องไม่ซ้ำกัน')
    for (const c of units.map((u) => u.barcode).filter(Boolean)) {
      const other = (await db.products.where('barcode').equals(c).first()) || (await db.products.where('unitBarcodes').equals(c).first())
      if (other && other.id !== product.id) return setError(`บาร์โค้ด ${c} เป็นของ "${other.name}" อยู่แล้ว`)
    }
    const data = {
      name: f.name.trim(),
      categoryId: f.categoryId === '' ? null : Number(f.categoryId),
      supplierId: f.supplierId === '' ? null : Number(f.supplierId),
      price: toSatang(f.price),
      cost: toSatang(f.cost),
      lowStock: parseInt(f.lowStock) || 0,
      barcode: f.barcode.trim() || undefined, // undefined = ไม่ใส่ใน unique index
      active: f.active ? 1 : 0,
      image: f.image,
      unit: f.unit.trim() || 'ชิ้น',
      units,
      unitBarcodes: units.map((u) => u.barcode).filter(Boolean),
    }
    try {
      if (isNew) {
        const stock = parseInt(f.stock) || 0
        await db.transaction('rw', db.products, db.stockMovements, async () => {
          const id = await db.products.add({ ...data, stock })
          if (stock) await db.stockMovements.add({ productId: id, createdAt: Date.now(), qty: stock, reason: 'initial' })
        })
        logAudit('product-add', `เพิ่ม "${data.name}" ราคา ฿${baht(data.price)} สต็อก ${stock}`)
      } else {
        const changes = []
        if (data.price !== product.price) changes.push(`ราคา ฿${baht(product.price)} → ฿${baht(data.price)}`)
        if (data.cost !== (product.cost || 0)) changes.push(`ต้นทุน ฿${baht(product.cost)} → ฿${baht(data.cost)}`)
        const unitText = (us) => (us || []).map((u) => `${u.name}=฿${baht(u.price)}`).join(', ')
        if (unitText(data.units) !== unitText(product.units)) changes.push(`หน่วยขาย: ${unitText(data.units) || '-'}`)
        if (changes.length) logAudit('price', `"${data.name}" ${changes.join(' · ')}`)
        // put แทน update เพื่อให้ลบ barcode/image ออกได้จริง
        await db.transaction('rw', db.products, async () => {
          const cur = (await db.products.get(product.id)) || product
          await db.products.put({ ...cur, ...data })
        })
      }
      onClose()
    } catch (err) {
      setError(err.name === 'ConstraintError' ? 'บาร์โค้ดนี้มีสินค้าอื่นใช้แล้ว' : err.message)
    }
  }

  const remove = async () => {
    const sold = await db.orderItems.where({ productId: product.id }).count()
    if (sold > 0) {
      if (confirm('สินค้านี้มีประวัติการขาย จะซ่อนแทนการลบ เพื่อให้รายงานยังถูกต้อง ตกลงไหม?')) {
        await db.products.update(product.id, { active: 0 })
        logAudit('product-delete', `ซ่อน "${product.name}"`)
        onClose()
      }
    } else if (confirm(`ลบ "${product.name}" ถาวร?`)) {
      await db.products.delete(product.id)
      logAudit('product-delete', `ลบ "${product.name}"`)
      onClose()
    }
  }

  return (
    <Modal title={isNew ? 'เพิ่มสินค้า' : 'แก้ไขสินค้า'} onClose={onClose}>
      <form className="space-y-3" onSubmit={save}>
        <div className="flex items-center gap-3">
          <ProductThumb product={{ name: f.name || '?', image: f.image }} />
          <label className="btn-ghost cursor-pointer text-sm">
            เลือกรูป
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={async (e) => e.target.files[0] && setF({ ...f, image: await shrinkImage(e.target.files[0]) })}
            />
          </label>
          {f.image && (
            <button type="button" className="text-sm text-rose-600" onClick={() => setF({ ...f, image: undefined })}>
              ลบรูป
            </button>
          )}
        </div>
        <Field label="ชื่อสินค้า *">
          <input className="input" value={f.name} onChange={set('name')} autoFocus />
        </Field>
        <Field label="หมวดหมู่">
          <select className="input" value={f.categoryId} onChange={set('categoryId')}>
            <option value="">— ไม่มี —</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="ซัพพลายเออร์หลัก">
          <select className="input" value={f.supplierId} onChange={set('supplierId')}>
            <option value="">— ไม่ระบุ —</option>
            {suppliers?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="ราคาขาย (บาท)">
            <input className="input" inputMode="decimal" value={f.price} onChange={set('price')} />
          </Field>
          <Field label="ต้นทุน (บาท)">
            <input className="input" inputMode="decimal" value={f.cost} onChange={set('cost')} />
          </Field>
          {isNew ? (
            <Field label="สต็อกเริ่มต้น">
              <input className="input" inputMode="numeric" value={f.stock} onChange={set('stock')} />
            </Field>
          ) : (
            <Field label="สต็อก">
              <div className="input bg-slate-50 text-slate-500">{product.stock} (ปรับที่ปุ่มสต็อก)</div>
            </Field>
          )}
          <Field label="เตือนเมื่อเหลือ ≤">
            <input className="input" inputMode="numeric" value={f.lowStock} onChange={set('lowStock')} />
          </Field>
        </div>
        <Field label="บาร์โค้ด">
          <div className="flex gap-2">
            <input
              className={`input ${duplicate ? 'border-amber-500 ring-2 ring-amber-200' : ''}`}
              value={f.barcode}
              onChange={set('barcode')}
              placeholder="สแกนหรือพิมพ์"
            />
            <button type="button" className="btn-ghost shrink-0 px-3" onClick={() => setScanning(true)} aria-label="สแกนด้วยกล้อง">
              📷
            </button>
          </div>
        </Field>
        {duplicate && (
          <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
            <div className="font-medium text-amber-800">⚠️ บาร์โค้ดนี้มีสินค้าอยู่แล้ว</div>
            <ExistingProduct product={duplicate} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary px-3 py-1 text-sm" onClick={() => onStock(duplicate)}>
                📦 เพิ่มสต็อกตัวนี้
              </button>
              <button type="button" className="btn-ghost px-3 py-1 text-sm" onClick={() => onOpenProduct(duplicate)}>
                ✏️ เปิดแก้ไขตัวนี้
              </button>
              <button type="button" className="btn-ghost px-3 py-1 text-sm" onClick={() => setF({ ...f, barcode: '' })}>
                ล้างบาร์โค้ด
              </button>
            </div>
          </div>
        )}
        {scanning && (
          <BarcodeScanner
            title="สแกนบาร์โค้ดสินค้า"
            onDetected={(code) => {
              setF((prev) => ({ ...prev, barcode: code }))
              setScanning(false)
            }}
            onClose={() => setScanning(false)}
          />
        )}
        <div className="rounded-lg border border-slate-200 p-3">
          <div className="mb-1 text-sm font-medium">หน่วยขาย</div>
          <div className="mb-2 flex items-center gap-2 text-sm">
            <span className="text-slate-600">นับสต็อกเป็น</span>
            <input className="input w-24 py-1" value={f.unit} onChange={set('unit')} placeholder="ชิ้น" />
          </div>
          <p className="mb-2 text-xs text-slate-500">
            ขายเป็นแพ็ค/ลังได้ด้วย เช่น “แพ็ค = 6 {f.unit || 'ชิ้น'} ราคา 40 บาท” ระบบตัดสต็อกเป็น{f.unit || 'ชิ้น'}ให้อัตโนมัติ
          </p>
          {f.units.map((u, i) => (
            <div key={i} className="mb-2 rounded-lg bg-slate-50 p-2">
              <div className="mb-1 flex items-center gap-1">
                <input className="input px-2 py-1" placeholder="ชื่อหน่วย เช่น แพ็ค / ลัง" value={u.name} onChange={(e) => setUnit(i, { name: e.target.value })} />
                <button type="button" className="px-2 text-slate-400 hover:text-rose-600" onClick={() => setF({ ...f, units: f.units.filter((_, j) => j !== i) })} aria-label="ลบหน่วย">
                  ✕
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1">
                <label className="text-xs text-slate-500">
                  1 {u.name || 'หน่วย'} = กี่{f.unit || 'ชิ้น'}
                  <input className="input px-2 py-1 text-sm" inputMode="numeric" value={u.qty} onChange={(e) => setUnit(i, { qty: e.target.value })} />
                </label>
                <label className="text-xs text-slate-500">
                  ราคาขาย (บาท)
                  <input className="input px-2 py-1 text-sm" inputMode="decimal" value={u.price} onChange={(e) => setUnit(i, { price: e.target.value })} />
                </label>
              </div>
              <input className="input mt-1 px-2 py-1 text-sm" placeholder="บาร์โค้ดของหน่วยนี้ (ถ้ามี)" value={u.barcode} onChange={(e) => setUnit(i, { barcode: e.target.value })} />
            </div>
          ))}
          <button type="button" className="text-sm text-emerald-700" onClick={() => setF({ ...f, units: [...f.units, { name: '', qty: '', price: '', barcode: '' }] })}>
            + เพิ่มหน่วยขาย (แพ็ค / ลัง)
          </button>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={!!f.active} onChange={(e) => setF({ ...f, active: e.target.checked ? 1 : 0 })} />
          แสดงในหน้าขาย
        </label>
        {error && <p className="rounded-lg bg-rose-50 p-2 text-sm text-rose-700">{error}</p>}
        <div className="flex gap-2 pt-2">
          {!isNew && (
            <button type="button" className="btn-ghost text-rose-600" onClick={remove}>
              ลบ
            </button>
          )}
          <button className="btn-primary ml-auto" disabled={!!duplicate}>
            บันทึก
          </button>
        </div>
      </form>
    </Modal>
  )
}

const Field = ({ label, children }) => (
  <div>
    <span className="label">{label}</span>
    {children}
  </div>
)

function StockModal({ productId, onClose }) {
  const product = useLiveQuery(() => db.products.get(productId), [productId])
  const moves = useLiveQuery(
    () => db.stockMovements.where({ productId }).reverse().sortBy('createdAt').then((m) => m.slice(0, 30)),
    [productId],
  )
  const [mode, setMode] = useState('restock')
  const [qty, setQty] = useState('')
  if (!product) return null

  const apply = async () => {
    const n = parseInt(qty)
    if (!Number.isFinite(n)) return
    if (mode === 'restock') {
      await adjustStock(productId, n, 'restock')
      logAudit('stock', `"${product.name}" รับเข้า +${n} (${product.stock} → ${product.stock + n})`)
    } else {
      await adjustStock(productId, n - product.stock, 'adjust') // นับจริงได้ n ชิ้น
      logAudit('stock', `"${product.name}" นับสต็อก ${product.stock} → ${n}`)
    }
    setQty('')
  }

  return (
    <Modal title={`สต็อก: ${product.name}`} onClose={onClose}>
      <div className="mb-4 text-center">
        <div className="text-sm text-slate-500">คงเหลือ</div>
        <div className="text-4xl font-bold">{product.stock}</div>
      </div>
      <div className="mb-2 grid grid-cols-2 gap-2">
        <button className={mode === 'restock' ? 'btn-primary' : 'btn-ghost'} onClick={() => setMode('restock')}>
          รับของเข้า (+)
        </button>
        <button className={mode === 'count' ? 'btn-primary' : 'btn-ghost'} onClick={() => setMode('count')}>
          นับสต็อกจริง
        </button>
      </div>
      <div className="flex gap-2">
        <input
          className="input"
          inputMode="numeric"
          placeholder={mode === 'restock' ? 'จำนวนที่รับเข้า' : 'จำนวนที่นับได้'}
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && apply()}
        />
        <button className="btn-primary" onClick={apply}>
          บันทึก
        </button>
      </div>
      <h3 className="mb-1 mt-5 text-sm font-semibold text-slate-600">ความเคลื่อนไหวล่าสุด</h3>
      <ul className="divide-y divide-slate-100 text-sm">
        {moves?.map((m) => (
          <li key={m.id} className="flex justify-between py-1.5">
            <span>
              {REASON[m.reason] || m.reason}
              {m.orderId && <span className="text-slate-400"> · บิล #{shortId(m.orderId)}</span>}
              <div className="text-xs text-slate-400">{dateTime(m.createdAt)}</div>
            </span>
            <span className={m.qty < 0 ? 'text-rose-600' : 'text-emerald-700'}>
              {m.qty > 0 ? '+' : ''}
              {m.qty}
            </span>
          </li>
        ))}
        {moves?.length === 0 && <li className="py-3 text-center text-slate-400">ยังไม่มีรายการ</li>}
      </ul>
    </Modal>
  )
}

function CategoryModal({ categories, onClose }) {
  const [name, setName] = useState('')
  const add = async () => {
    if (!name.trim()) return
    await db.categories.add({ name: name.trim() })
    setName('')
  }
  const rename = async (c) => {
    const n = prompt('ชื่อหมวดหมู่ใหม่', c.name)
    if (n?.trim()) await db.categories.update(c.id, { name: n.trim() })
  }
  const remove = async (c) => {
    if (!confirm(`ลบหมวด "${c.name}"? สินค้าในหมวดนี้จะกลายเป็น "ไม่มีหมวด"`)) return
    await db.transaction('rw', db.categories, db.products, async () => {
      await db.products.where({ categoryId: c.id }).modify({ categoryId: null })
      await db.categories.delete(c.id)
    })
  }
  return (
    <Modal title="หมวดหมู่" onClose={onClose}>
      <div className="mb-3 flex gap-2">
        <input className="input" placeholder="ชื่อหมวดใหม่" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button className="btn-primary" onClick={add}>
          เพิ่ม
        </button>
      </div>
      <ul className="divide-y divide-slate-100">
        {categories.map((c) => (
          <li key={c.id} className="flex items-center gap-2 py-2">
            <span className="flex-1">{c.name}</span>
            <button className="text-sm text-slate-500" onClick={() => rename(c)}>
              แก้ชื่อ
            </button>
            <button className="text-sm text-rose-600" onClick={() => remove(c)}>
              ลบ
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  )
}
