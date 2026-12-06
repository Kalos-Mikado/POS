import { baht } from './format'

/*
 * โปรโมชั่น 3 แบบ
 * - buyget:  ซื้อ X แถม Y  (ตัวที่ถูกที่สุดในแต่ละชุดฟรี)
 * - bundle:  N ชิ้น ราคา P บาท (เช่น 3 ชิ้น 100)
 * - percent: ลด X% (ตั้งยอดขั้นต่ำได้)
 * ใช้กับ: ทุกสินค้า / บางหมวด / บางสินค้า และกำหนดวันที่ วันในสัปดาห์ ช่วงเวลาได้
 * ซื้อ X แถม Y และ N ชิ้น P บาท นับเฉพาะหน่วยหลัก (ชิ้น) ไม่นับแพ็ค/ลัง
 * สินค้า 1 ชิ้นใช้ได้ 1 โปร (ชุด → แถม → ลด %)
 */

export const PROMO_TYPES = {
  buyget: 'ซื้อ X แถม Y',
  bundle: 'เหมาจำนวน (N ชิ้น P บาท)',
  percent: 'ลดเป็น %',
}

export const DAYS = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส']

export const emptyPromo = () => ({
  name: '',
  type: 'buyget',
  active: 1,
  scope: 'all',
  categoryIds: [],
  productIds: [],
  buy: 2,
  get: 1,
  bundleQty: 3,
  bundlePrice: 10000,
  percent: 10,
  minSpend: 0,
  startDate: null,
  endDate: null,
  days: [],
  timeFrom: '',
  timeTo: '',
})

const minutes = (hhmm) => {
  if (!hhmm) return null
  const [h, m] = hhmm.split(':').map(Number)
  return Number.isFinite(h) ? h * 60 + (m || 0) : null
}

/** โปรนี้ใช้ได้ ณ เวลา now หรือไม่ */
export function isPromoActive(p, now = Date.now()) {
  if (!p.active) return false
  if (p.startDate && now < p.startDate) return false
  if (p.endDate && now >= p.endDate) return false
  const d = new Date(now)
  if (p.days?.length && !p.days.includes(d.getDay())) return false
  const from = minutes(p.timeFrom)
  const to = minutes(p.timeTo)
  const cur = d.getHours() * 60 + d.getMinutes()
  if (from != null && to != null) {
    if (from <= to ? cur < from || cur >= to : cur < from && cur >= to) return false // รองรับข้ามเที่ยงคืน
  }
  return true
}

const eligible = (p, productId, categoryId) =>
  p.scope === 'products' ? p.productIds?.includes(productId) : p.scope === 'category' ? p.categoryIds?.includes(categoryId) : true

/** ข้อความอธิบายโปรแบบสั้น */
export function promoSummary(p) {
  const when = []
  if (p.days?.length && p.days.length < 7) when.push(`ทุกวัน${p.days.map((d) => DAYS[d]).join(',')}`)
  if (p.timeFrom && p.timeTo) when.push(`${p.timeFrom}–${p.timeTo}`)
  const rule =
    p.type === 'buyget'
      ? `ซื้อ ${p.buy} แถม ${p.get}`
      : p.type === 'bundle'
        ? `${p.bundleQty} ชิ้น ฿${baht(p.bundlePrice)}`
        : `ลด ${p.percent}%${p.minSpend ? ` เมื่อซื้อครบ ฿${baht(p.minSpend)}` : ''}`
  return [rule, ...when].join(' · ')
}

/**
 * คำนวณส่วนลดโปรโมชั่นของตะกร้า
 * cart: [{ key, productId, price, qty, unitQty }]
 * productInfo: Map(productId → { categoryId })
 * คืนค่า [{ id, name, amount }]
 */
export function computePromos(cart, promos, productInfo, now = Date.now()) {
  const active = (promos || []).filter((p) => isPromoActive(p, now))
  if (!active.length || !cart.length) return []

  // แตกเป็นรายชิ้น (เฉพาะหน่วยหลัก) เพื่อให้แต่ละชิ้นถูกใช้กับโปรได้ครั้งเดียว
  const units = []
  for (const l of cart) {
    if ((l.unitQty || 1) !== 1) continue
    for (let i = 0; i < l.qty; i++) units.push({ key: l.key, productId: l.productId, price: l.price, used: false })
  }
  const catOf = (id) => productInfo.get(id)?.categoryId ?? null
  const result = []

  const takeGroups = (p, size, perGroup) => {
    const pool = units.filter((u) => !u.used && eligible(p, u.productId, catOf(u.productId))).sort((a, b) => b.price - a.price)
    const groups = Math.floor(pool.length / size)
    let amount = 0
    for (let g = 0; g < groups; g++) {
      const chunk = pool.slice(g * size, (g + 1) * size)
      const d = perGroup(chunk)
      if (d <= 0) continue
      chunk.forEach((u) => (u.used = true))
      amount += d
    }
    return amount
  }

  for (const p of active.filter((p) => p.type === 'bundle')) {
    const n = Math.max(1, p.bundleQty || 0)
    const amount = takeGroups(p, n, (chunk) => chunk.reduce((s, u) => s + u.price, 0) - (p.bundlePrice || 0))
    if (amount > 0) result.push({ id: p.id, name: p.name || promoSummary(p), amount })
  }
  for (const p of active.filter((p) => p.type === 'buyget')) {
    const buy = Math.max(1, p.buy || 0)
    const get = Math.max(1, p.get || 0)
    const amount = takeGroups(p, buy + get, (chunk) =>
      chunk
        .slice(-get)
        .reduce((s, u) => s + u.price, 0),
    )
    if (amount > 0) result.push({ id: p.id, name: p.name || promoSummary(p), amount })
  }
  for (const p of active.filter((p) => p.type === 'percent')) {
    // ยอดของสินค้าที่เข้าเงื่อนไข หักชิ้นที่ใช้โปรอื่นไปแล้ว
    let base = 0
    for (const l of cart) {
      if (!eligible(p, l.productId, catOf(l.productId))) continue
      const usedHere = units.filter((u) => u.key === l.key && u.used).length
      base += l.price * l.qty - usedHere * l.price
    }
    if (base <= 0 || base < (p.minSpend || 0)) continue
    const amount = Math.round((base * Math.min(100, Math.max(0, p.percent || 0))) / 100)
    if (amount > 0) result.push({ id: p.id, name: p.name || promoSummary(p), amount })
  }
  return result
}
