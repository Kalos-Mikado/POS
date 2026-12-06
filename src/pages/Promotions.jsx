import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { baht, fromDateInput, toBahtInput, toDateInput, toSatang } from '../lib/format'
import { DAYS, emptyPromo, isPromoActive, PROMO_TYPES, promoSummary } from '../lib/promotions'
import { logAudit } from '../lib/audit'
import PageHeader, { Empty } from '../components/PageHeader'
import Modal from '../components/Modal'

export default function Promotions() {
  const promos = useLiveQuery(() => db.promotions.toArray(), [])
  const [editing, setEditing] = useState(null)

  return (
    <div className="mx-auto max-w-3xl p-4 pb-10">
      <PageHeader icon="🎁" title="โปรโมชั่น" desc="ระบบคิดส่วนลดในตะกร้าให้อัตโนมัติเมื่อสินค้าเข้าเงื่อนไข">
        <button className="btn-primary" onClick={() => setEditing(emptyPromo())}>
          + สร้างโปรโมชั่น
        </button>
      </PageHeader>

      <div className="card divide-y divide-slate-100">
        {promos?.length === 0 && (
          <Empty icon="🎁" title="ยังไม่มีโปรโมชั่น" hint="ตัวอย่าง: ซื้อ 2 แถม 1, น้ำ 3 ขวด 20 บาท, ลด 10% ช่วง 18:00–20:00">
            <button className="btn-primary mt-2" onClick={() => setEditing(emptyPromo())}>
              + สร้างโปรโมชั่นแรก
            </button>
          </Empty>
        )}
        {promos?.map((p) => {
          const live = isPromoActive(p)
          return (
            <div key={p.id} className={`flex items-center gap-3 p-3 ${p.active ? '' : 'opacity-50'}`}>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 font-medium">
                  <span className="truncate">{p.name || promoSummary(p)}</span>
                  {p.active ? (
                    live ? (
                      <span className="shrink-0 rounded-full bg-emerald-100 px-2 text-xs text-emerald-700">ใช้อยู่ตอนนี้</span>
                    ) : (
                      <span className="shrink-0 rounded-full bg-slate-100 px-2 text-xs text-slate-500">นอกช่วงเวลา</span>
                    )
                  ) : (
                    <span className="shrink-0 rounded-full bg-slate-100 px-2 text-xs text-slate-500">ปิดอยู่</span>
                  )}
                </div>
                <div className="truncate text-xs text-slate-500">{promoSummary(p)}</div>
              </div>
              <label className="flex items-center gap-1 text-sm">
                <input
                  type="checkbox"
                  checked={!!p.active}
                  onChange={async (e) => {
                    await db.promotions.update(p.id, { active: e.target.checked ? 1 : 0 })
                    logAudit('promo', `${e.target.checked ? 'เปิด' : 'ปิด'}โปร "${p.name || promoSummary(p)}"`)
                  }}
                />
                เปิด
              </label>
              <button className="btn-ghost px-3" onClick={() => setEditing(p)}>
                แก้ไข
              </button>
            </div>
          )
        })}
      </div>
      {editing && <PromoForm promo={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function PromoForm({ promo, onClose }) {
  const products = useLiveQuery(() => db.products.where('active').equals(1).sortBy('name'), [])
  const categories = useLiveQuery(() => db.categories.orderBy('name').toArray(), [])
  const [p, setP] = useState({ ...emptyPromo(), ...promo })
  const [find, setFind] = useState('')
  const [error, setError] = useState('')
  const set = (k, v) => setP((x) => ({ ...x, [k]: v }))
  const toggle = (k, v) => set(k, p[k].includes(v) ? p[k].filter((x) => x !== v) : [...p[k], v])
  const isNew = !promo.id

  const productList = useMemo(() => {
    const q = find.trim().toLowerCase()
    return (products || []).filter((x) => p.productIds.includes(x.id) || !q || x.name.toLowerCase().includes(q)).slice(0, 60)
  }, [products, find, p.productIds])

  const save = async (e) => {
    e.preventDefault()
    if (p.scope === 'products' && !p.productIds.length) return setError('เลือกสินค้าอย่างน้อย 1 รายการ')
    if (p.scope === 'category' && !p.categoryIds.length) return setError('เลือกหมวดอย่างน้อย 1 หมวด')
    if (p.type === 'percent' && !(p.percent > 0 && p.percent <= 100)) return setError('ส่วนลดต้องอยู่ระหว่าง 1–100%')
    if ((p.timeFrom && !p.timeTo) || (!p.timeFrom && p.timeTo)) return setError('ใส่เวลาเริ่มและเวลาสิ้นสุดให้ครบ')
    const data = { ...p, name: p.name.trim() }
    if (isNew) await db.promotions.add(data)
    else await db.promotions.put(data)
    logAudit('promo', `${isNew ? 'สร้าง' : 'แก้ไข'}โปร "${data.name || promoSummary(data)}" (${promoSummary(data)})`)
    onClose()
  }

  const remove = async () => {
    if (!confirm('ลบโปรโมชั่นนี้?')) return
    await db.promotions.delete(promo.id)
    logAudit('promo', `ลบโปร "${promo.name || promoSummary(promo)}"`)
    onClose()
  }

  return (
    <Modal title={isNew ? 'สร้างโปรโมชั่น' : 'แก้ไขโปรโมชั่น'} onClose={onClose}>
      <form className="space-y-4" onSubmit={save}>
        <div>
          <label className="label">1. ประเภท</label>
          <div className="grid grid-cols-3 gap-2">
            {Object.entries(PROMO_TYPES).map(([k, label]) => (
              <button type="button" key={k} className={`${p.type === k ? 'btn-primary' : 'btn-ghost'} px-2 text-sm`} onClick={() => set('type', k)}>
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-lg bg-slate-50 p-3">
          {p.type === 'buyget' && (
            <div className="flex items-center gap-2">
              ซื้อ <Num value={p.buy} onChange={(v) => set('buy', v)} /> ชิ้น แถม <Num value={p.get} onChange={(v) => set('get', v)} /> ชิ้น
            </div>
          )}
          {p.type === 'bundle' && (
            <div className="flex flex-wrap items-center gap-2">
              <Num value={p.bundleQty} onChange={(v) => set('bundleQty', v)} /> ชิ้น ราคา
              <input className="input w-28" inputMode="decimal" value={toBahtInput(p.bundlePrice)} onChange={(e) => set('bundlePrice', toSatang(e.target.value))} />
              บาท
            </div>
          )}
          {p.type === 'percent' && (
            <div className="flex flex-wrap items-center gap-2">
              ลด <Num value={p.percent} onChange={(v) => set('percent', v)} /> %
              <span className="ml-2">เมื่อซื้อครบ</span>
              <input className="input w-28" inputMode="decimal" value={toBahtInput(p.minSpend)} onChange={(e) => set('minSpend', toSatang(e.target.value))} placeholder="0" />
              บาท
            </div>
          )}
          <p className="mt-2 text-xs text-slate-500">
            {p.type === 'buyget' && 'ตัวที่ราคาถูกที่สุดในแต่ละชุดจะฟรี · นับเฉพาะหน่วยหลัก (ไม่นับแพ็ค/ลัง)'}
            {p.type === 'bundle' && 'ระบบจัดชุดให้อัตโนมัติ ชิ้นที่เหลือคิดราคาปกติ · นับเฉพาะหน่วยหลัก'}
            {p.type === 'percent' && 'ใส่ยอดขั้นต่ำเป็น 0 ถ้าไม่ต้องการขั้นต่ำ'}
          </p>
        </div>

        <div>
          <label className="label">2. ใช้กับสินค้า</label>
          <select className="input" value={p.scope} onChange={(e) => set('scope', e.target.value)}>
            <option value="all">ทุกสินค้า</option>
            <option value="category">บางหมวด</option>
            <option value="products">เลือกสินค้า</option>
          </select>
          {p.scope === 'category' && (
            <div className="mt-2 flex flex-wrap gap-2">
              {categories?.map((c) => (
                <Pill key={c.id} on={p.categoryIds.includes(c.id)} onClick={() => toggle('categoryIds', c.id)}>
                  {c.name}
                </Pill>
              ))}
            </div>
          )}
          {p.scope === 'products' && (
            <div className="mt-2 space-y-2">
              <input className="input" placeholder="ค้นหาสินค้า" value={find} onChange={(e) => setFind(e.target.value)} />
              <div className="flex max-h-48 flex-wrap gap-2 overflow-auto">
                {productList.map((x) => (
                  <Pill key={x.id} on={p.productIds.includes(x.id)} onClick={() => toggle('productIds', x.id)}>
                    {x.name} <span className="opacity-70">฿{baht(x.price)}</span>
                  </Pill>
                ))}
              </div>
              <p className="text-xs text-slate-500">เลือกแล้ว {p.productIds.length} รายการ</p>
            </div>
          )}
        </div>

        <div>
          <label className="label">3. ช่วงเวลา (เว้นว่าง = ใช้ได้ตลอด)</label>
          <div className="grid grid-cols-2 gap-2 [&_input]:min-w-0 [&>div]:min-w-0">
            <div>
              <span className="text-xs text-slate-500">ตั้งแต่วันที่</span>
              <input type="date" className="input" value={p.startDate ? toDateInput(p.startDate) : ''} onChange={(e) => set('startDate', e.target.value ? fromDateInput(e.target.value) : null)} />
            </div>
            <div>
              <span className="text-xs text-slate-500">ถึงวันที่ (รวมวันนั้น)</span>
              <input
                type="date"
                className="input"
                value={p.endDate ? toDateInput(p.endDate - 1) : ''}
                onChange={(e) => set('endDate', e.target.value ? fromDateInput(e.target.value) + 86400000 : null)}
              />
            </div>
            <div>
              <span className="text-xs text-slate-500">เวลาเริ่ม</span>
              <input type="time" className="input" value={p.timeFrom} onChange={(e) => set('timeFrom', e.target.value)} />
            </div>
            <div>
              <span className="text-xs text-slate-500">เวลาสิ้นสุด</span>
              <input type="time" className="input" value={p.timeTo} onChange={(e) => set('timeTo', e.target.value)} />
            </div>
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {DAYS.map((d, i) => (
              <Pill key={d} on={p.days.includes(i)} onClick={() => toggle('days', i)}>
                {d}
              </Pill>
            ))}
            <span className="self-center text-xs text-slate-500">{p.days.length ? '' : 'ทุกวัน'}</span>
          </div>
        </div>

        <div>
          <label className="label">4. ชื่อโปร (แสดงในตะกร้าและใบเสร็จ)</label>
          <input className="input" value={p.name} onChange={(e) => set('name', e.target.value)} placeholder={promoSummary(p)} />
        </div>

        {error && <p className="rounded-lg bg-rose-50 p-2 text-sm text-rose-700">{error}</p>}
        <div className="flex gap-2">
          {!isNew && (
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

const Num = ({ value, onChange }) => (
  <input className="input w-20 text-center" inputMode="numeric" value={value ?? ''} onChange={(e) => onChange(parseInt(e.target.value) || 0)} />
)

const Pill = ({ on, children, ...props }) => (
  <button
    type="button"
    {...props}
    className={`rounded-full border px-3 py-1 text-sm ${on ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-200 bg-white text-slate-600'}`}
  >
    {children}
  </button>
)
