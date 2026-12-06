import { shortId } from '../cloud/ids'
import { baseQty, db } from '../db/db'
import { toDateInput } from './format'

// ไลบรารี Excel โหลดเฉพาะตอนใช้ (dynamic import) เพื่อให้แอปหลักเปิดเร็ว
const loadWriter = () => import('write-excel-file/browser').then((m) => m.default)
const loadReader = () => import('read-excel-file/browser').then((m) => m.readSheet)

const bold = (value) => ({ value, fontWeight: 'bold' })
const baht = (satang) => Math.round(satang || 0) / 100
const MONEY = '#,##0.00'
const money = (satang) => ({ value: baht(satang), type: Number, format: MONEY })
// Excel ไม่มีเขตเวลา และไลบรารีเขียนวันที่เป็น UTC จึงเลื่อนให้เป็นเวลาท้องถิ่นก่อน
// (ไม่เช่นนั้นบิลตอนตี 2 ในไทย จะแสดงเป็น 1 ทุ่มของวันก่อน)
const localDateTime = (ts) => ({
  value: new Date(ts - new Date(ts).getTimezoneOffset() * 60000),
  type: Date,
  format: 'yyyy-mm-dd hh:mm',
})

/* ------------------------------------------------------------------ */
/* คอลัมน์ไฟล์สินค้า (ใช้ทั้งส่งออก และเป็นแม่แบบสำหรับนำเข้า)            */
/* ------------------------------------------------------------------ */

export const PRODUCT_COLUMNS = [
  { key: 'name', title: 'ชื่อสินค้า', required: true },
  { key: 'category', title: 'หมวดหมู่' },
  { key: 'price', title: 'ราคาขาย' },
  { key: 'cost', title: 'ต้นทุน' },
  { key: 'stock', title: 'สต็อก' },
  { key: 'lowStock', title: 'เตือนเมื่อเหลือ' },
  { key: 'barcode', title: 'บาร์โค้ด' },
]

// ยอมรับหัวคอลัมน์ได้หลายแบบ (ไทย/อังกฤษ) เพื่อให้ใช้ไฟล์จากที่อื่นได้ง่าย
const HEADER_ALIASES = {
  name: ['ชื่อสินค้า', 'ชื่อ', 'สินค้า', 'name', 'product', 'product name'],
  category: ['หมวดหมู่', 'หมวด', 'category'],
  price: ['ราคาขาย', 'ราคา', 'price'],
  cost: ['ต้นทุน', 'ราคาทุน', 'cost'],
  stock: ['สต็อก', 'สต๊อก', 'คงเหลือ', 'จำนวน', 'stock', 'qty', 'quantity'],
  lowStock: ['เตือนเมื่อเหลือ', 'จุดสั่งซื้อ', 'low stock', 'lowstock', 'min'],
  barcode: ['บาร์โค้ด', 'บาร์โค๊ด', 'barcode', 'sku', 'รหัสสินค้า'],
}

const norm = (s) => String(s ?? '').trim().toLowerCase()

/** ดาวน์โหลดไฟล์ Excel สินค้าทั้งหมด (เปิดแก้ใน Excel แล้วนำเข้ากลับได้) */
export async function exportProducts() {
  const writeXlsxFile = await loadWriter()
  const [products, categories] = await Promise.all([db.products.orderBy('name').toArray(), db.categories.toArray()])
  const catName = Object.fromEntries(categories.map((c) => [c.id, c.name]))
  const rows = [
    PRODUCT_COLUMNS.map((c) => bold(c.title)),
    ...products.map((p) => [
      p.name,
      catName[p.categoryId] || '',
      money(p.price),
      money(p.cost),
      p.stock,
      p.lowStock ?? 0,
      // เก็บบาร์โค้ดเป็นข้อความ ไม่ให้ Excel ตัดเลข 0 ข้างหน้า
      { value: p.barcode || '', type: String },
    ]),
  ]
  await writeXlsxFile(rows, {
    sheet: 'สินค้า',
    columns: [{ width: 30 }, { width: 16 }, { width: 12 }, { width: 12 }, { width: 10 }, { width: 14 }, { width: 18 }],
    stickyRowsCount: 1,
  }).toFile(`สินค้า-${toDateInput(Date.now())}.xlsx`)
}

/** ไฟล์แม่แบบเปล่าพร้อมตัวอย่าง 1 แถว */
export async function downloadTemplate() {
  const writeXlsxFile = await loadWriter()
  await writeXlsxFile(
    [
      PRODUCT_COLUMNS.map((c) => bold(c.title)),
      ['น้ำดื่ม 600ml', 'เครื่องดื่ม', 7, 4, 48, 5, { value: '8850999320014', type: String }],
    ],
    { sheet: 'สินค้า', columns: [{ width: 30 }, { width: 16 }, { width: 12 }, { width: 12 }, { width: 10 }, { width: 14 }, { width: 18 }] },
  ).toFile('แม่แบบนำเข้าสินค้า.xlsx')
}

/* ------------------------------------------------------------------ */
/* นำเข้า                                                              */
/* ------------------------------------------------------------------ */

/** อ่าน CSV แบบง่าย (รองรับเครื่องหมายคำพูด, คอมมา/เซมิโคลอน/แท็บ) */
function parseCsv(text) {
  text = text.replace(/^﻿/, '')
  const firstLine = text.split(/\r?\n/, 1)[0]
  const delim = [',', ';', '\t'].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0]
  const rows = []
  let row = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') q = false
      else cell += ch
    } else if (ch === '"') q = true
    else if (ch === delim) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''))
}

const toNumber = (v) => {
  if (v == null || v === '') return null
  if (typeof v === 'number') return v
  const n = parseFloat(String(v).replace(/[,฿\s]/g, ''))
  return Number.isFinite(n) ? n : NaN
}

/**
 * อ่านไฟล์ แล้วเทียบกับสินค้าเดิม คืนค่าแผนการนำเข้าให้ผู้ใช้ตรวจก่อนกดยืนยัน
 * จับคู่สินค้าเดิมด้วยบาร์โค้ดก่อน ถ้าไม่มีจึงจับคู่ด้วยชื่อ
 */
export async function parseProductFile(file) {
  let rows
  if (/\.csv$|\.txt$/i.test(file.name) || file.type === 'text/csv') {
    rows = parseCsv(await file.text())
  } else {
    const readSheet = await loadReader()
    rows = await readSheet(file)
  }
  if (!rows.length) throw new Error('ไฟล์ว่าง')

  // หาแถวหัวตาราง (อาจมีชื่อร้าน/หัวกระดาษอยู่ข้างบน) ใน 10 แถวแรก
  let headerIdx = -1, colOf = {}
  for (let r = 0; r < Math.min(rows.length, 10) && headerIdx < 0; r++) {
    const map = {}
    rows[r].forEach((h, i) => {
      for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
        if (aliases.includes(norm(h)) && map[key] == null) map[key] = i
      }
    })
    if (map.name != null) { headerIdx = r; colOf = map }
  }
  if (headerIdx < 0) throw new Error('ไม่พบคอลัมน์ "ชื่อสินค้า" ในไฟล์ ลองดาวน์โหลดไฟล์แม่แบบไปใช้')

  const [products, categories] = await Promise.all([db.products.toArray(), db.categories.toArray()])
  const byBarcode = new Map(products.filter((p) => p.barcode).map((p) => [p.barcode, p]))
  const byName = new Map(products.map((p) => [norm(p.name), p]))
  const catByName = new Map(categories.map((c) => [norm(c.name), c]))

  const items = [], errors = [], seenBarcodes = new Set()
  const newCategories = new Set()

  rows.slice(headerIdx + 1).forEach((r, i) => {
    const line = headerIdx + i + 2 // เลขแถวตามที่เห็นใน Excel
    const get = (k) => (colOf[k] == null ? undefined : r[colOf[k]])
    const name = String(get('name') ?? '').trim()
    if (!name) {
      if (r.some((c) => String(c ?? '').trim())) errors.push(`แถว ${line}: ไม่มีชื่อสินค้า`)
      return
    }
    const nums = {}
    for (const k of ['price', 'cost', 'stock', 'lowStock']) {
      nums[k] = toNumber(get(k))
      if (Number.isNaN(nums[k])) {
        errors.push(`แถว ${line} (${name}): "${PRODUCT_COLUMNS.find((c) => c.key === k).title}" ไม่ใช่ตัวเลข`)
        return
      }
    }
    if (nums.price != null && nums.price < 0) return errors.push(`แถว ${line} (${name}): ราคาติดลบ`)

    let barcode = get('barcode')
    barcode = barcode == null || barcode === '' ? undefined : String(barcode).trim()
    if (barcode && seenBarcodes.has(barcode)) return errors.push(`แถว ${line} (${name}): บาร์โค้ด ${barcode} ซ้ำในไฟล์`)
    if (barcode) seenBarcodes.add(barcode)

    const existing = (barcode && byBarcode.get(barcode)) || byName.get(norm(name))
    if (barcode && existing && existing.barcode !== barcode && byBarcode.get(barcode)) {
      return errors.push(`แถว ${line} (${name}): บาร์โค้ดนี้เป็นของ "${byBarcode.get(barcode).name}"`)
    }

    const category = String(get('category') ?? '').trim()
    if (category && !catByName.has(norm(category))) newCategories.add(category)

    items.push({
      line, name, category, barcode, existing,
      price: nums.price == null ? null : Math.round(nums.price * 100),
      cost: nums.cost == null ? null : Math.round(nums.cost * 100),
      stock: nums.stock == null ? null : Math.round(nums.stock),
      lowStock: nums.lowStock == null ? null : Math.round(nums.lowStock),
    })
  })

  return {
    items,
    errors,
    newCategories: [...newCategories],
    addCount: items.filter((i) => !i.existing).length,
    updateCount: items.filter((i) => i.existing).length,
  }
}

/**
 * บันทึกตามแผน: เพิ่มสินค้าใหม่ / อัปเดตสินค้าเดิม
 * ช่องที่เว้นว่างในไฟล์ = ไม่แก้ค่าเดิม
 * สต็อกในไฟล์ = ยอดที่นับได้จริง (บันทึกเป็นการปรับยอดในประวัติสต็อก)
 */
export async function applyProductImport(plan) {
  return db.transaction('rw', db.products, db.categories, db.stockMovements, async () => {
    const catId = new Map((await db.categories.toArray()).map((c) => [norm(c.name), c.id]))
    for (const name of plan.newCategories) {
      if (!catId.has(norm(name))) catId.set(norm(name), await db.categories.add({ name }))
    }
    const now = Date.now()
    for (const it of plan.items) {
      const categoryId = it.category ? catId.get(norm(it.category)) : undefined
      if (it.existing) {
        const cur = await db.products.get(it.existing.id)
        if (!cur) continue
        const patch = { name: it.name }
        if (categoryId !== undefined) patch.categoryId = categoryId
        if (it.price != null) patch.price = it.price
        if (it.cost != null) patch.cost = it.cost
        if (it.lowStock != null) patch.lowStock = it.lowStock
        if (it.barcode) patch.barcode = it.barcode
        if (it.stock != null && it.stock !== cur.stock) {
          patch.stock = it.stock
          await db.stockMovements.add({ productId: cur.id, createdAt: now, qty: it.stock - cur.stock, reason: 'import' })
        }
        await db.products.update(cur.id, patch)
      } else {
        const stock = it.stock ?? 0
        const id = await db.products.add({
          name: it.name,
          categoryId: categoryId ?? null,
          price: it.price ?? 0,
          cost: it.cost ?? 0,
          stock,
          lowStock: it.lowStock ?? 5,
          barcode: it.barcode,
          active: 1,
        })
        if (stock) await db.stockMovements.add({ productId: id, createdAt: now, qty: stock, reason: 'import' })
      }
    }
  })
}

/* ------------------------------------------------------------------ */
/* รายงานยอดขาย                                                         */
/* ------------------------------------------------------------------ */

const METHOD = { cash: 'เงินสด', promptpay: 'พร้อมเพย์' }

/**
 * ส่งออกรายงานช่วงวันที่ เป็นไฟล์เดียวหลายชีต:
 * สรุปรายวัน / รายการบิล / รายละเอียดสินค้าที่ขาย / สรุปตามสินค้า
 */
export async function exportSalesReport(from, to, label) {
  const writeXlsxFile = await loadWriter()
  const orders = await db.orders.where('createdAt').between(from, to, true, false).sortBy('createdAt')
  const items = await db.orderItems.where('orderId').anyOf(orders.map((o) => o.id)).toArray()
  const orderById = new Map(orders.map((o) => [o.id, o]))
  const paid = orders.filter((o) => o.status === 'paid')
  const paidIds = new Set(paid.map((o) => o.id))
  const billNo = (id) => `#${shortId(id)}`

  // ชีต 1: สรุปรายวัน
  const days = new Map()
  for (const o of paid) {
    const d = toDateInput(o.createdAt)
    const x = days.get(d) || { bills: 0, sales: 0, discount: 0, vat: 0, cash: 0, promptpay: 0, cost: 0 }
    x.bills++
    x.sales += o.total
    x.discount += o.discount + (o.promoDiscount || 0)
    x.vat += o.vat || 0
    x[o.method] = (x[o.method] || 0) + o.total
    days.set(d, x)
  }
  for (const it of items) {
    if (!paidIds.has(it.orderId)) continue
    days.get(toDateInput(orderById.get(it.orderId).createdAt)).cost += (it.cost || 0) * it.qty
  }
  const dayRows = [...days.entries()].sort(([a], [b]) => a.localeCompare(b))
  const sum = (k) => dayRows.reduce((s, [, x]) => s + x[k], 0)
  const summary = [
    ['วันที่', 'จำนวนบิล', 'ยอดขาย', 'ส่วนลด', 'VAT', 'เงินสด', 'พร้อมเพย์', 'ต้นทุน', 'กำไรขั้นต้น'].map(bold),
    ...dayRows.map(([d, x]) => [
      d, x.bills, money(x.sales), money(x.discount), money(x.vat), money(x.cash), money(x.promptpay), money(x.cost), money(x.sales - x.cost),
    ]),
    [
      bold('รวม'), { value: sum('bills'), fontWeight: 'bold' },
      ...['sales', 'discount', 'vat', 'cash', 'promptpay', 'cost'].map((k) => ({ ...money(sum(k)), fontWeight: 'bold' })),
      { ...money(sum('sales') - sum('cost')), fontWeight: 'bold' },
    ],
  ]

  // ชีต 2: รายการบิล (รวมบิลที่ยกเลิก เพื่อให้ตรวจสอบย้อนหลังได้)
  const bills = [
    ['เลขบิล', 'วันเวลา', 'สถานะ', 'ชำระด้วย', 'รวม', 'ส่วนลด', 'ส่วนลดจากแต้ม', 'ยอดสุทธิ', 'VAT', 'รับเงิน', 'เงินทอน', 'พนักงาน', 'ลูกค้า', 'แต้มที่ใช้', 'แต้มที่ได้'].map(bold),
    ...orders.map((o) => [
      billNo(o.id),
      localDateTime(o.createdAt),
      o.status === 'void' ? 'ยกเลิก' : 'ชำระแล้ว',
      METHOD[o.method] || o.method,
      money(o.subtotal), money(o.discount), money(o.pointDiscount), money(o.total), money(o.vat), money(o.paid), money(o.change),
      o.staffName || '', o.customerName || '', o.pointsRedeemed || 0, o.pointsEarned || 0,
    ]),
  ]

  // ชีต 3: รายละเอียดสินค้าในแต่ละบิล
  const lines = [
    ['เลขบิล', 'วันเวลา', 'สินค้า', 'จำนวน', 'ราคาต่อหน่วย', 'รวม', 'ต้นทุนรวม', 'สถานะบิล'].map(bold),
    ...items
      .sort((a, b) => a.orderId - b.orderId)
      .map((it) => {
        const o = orderById.get(it.orderId)
        return [
          billNo(it.orderId),
          localDateTime(o.createdAt),
          it.name, it.qty, money(it.price), money(it.price * it.qty), money((it.cost || 0) * it.qty),
          o.status === 'void' ? 'ยกเลิก' : 'ชำระแล้ว',
        ]
      }),
  ]

  // ชีต 4: สรุปตามสินค้า (เฉพาะบิลที่ชำระแล้ว)
  const byProduct = new Map()
  for (const it of items) {
    if (!paidIds.has(it.orderId)) continue
    const x = byProduct.get(it.productId) || { name: it.name, qty: 0, amount: 0, cost: 0 }
    x.qty += baseQty(it)
    x.amount += it.qty * it.price
    x.cost += it.qty * (it.cost || 0)
    byProduct.set(it.productId, x)
  }
  const products = [
    ['สินค้า', 'จำนวนที่ขาย', 'ยอดขาย', 'ต้นทุน', 'กำไรขั้นต้น'].map(bold),
    ...[...byProduct.values()]
      .sort((a, b) => b.amount - a.amount)
      .map((x) => [x.name, x.qty, money(x.amount), money(x.cost), money(x.amount - x.cost)]),
  ]

  const w = (...ws) => ws.map((width) => ({ width }))
  await writeXlsxFile(
    [
      { sheet: 'สรุปรายวัน', data: summary, columns: w(12, 10, 14, 12, 12, 14, 14, 14, 14), stickyRowsCount: 1 },
      { sheet: 'รายการบิล', data: bills, columns: w(10, 17, 10, 11, 12, 10, 13, 12, 10, 12, 10, 14, 18, 10, 10), stickyRowsCount: 1 },
      { sheet: 'รายละเอียดสินค้า', data: lines, columns: w(10, 17, 28, 8, 13, 12, 12, 10), stickyRowsCount: 1 },
      { sheet: 'สรุปตามสินค้า', data: products, columns: w(28, 12, 14, 14, 14), stickyRowsCount: 1 },
    ],
  ).toFile(`รายงานยอดขาย-${label}.xlsx`)
}
