import Dexie from 'dexie'
import { getCloud, isCloud } from '../cloud/state'
import { nextId, shortId } from '../cloud/ids'

// เงินทั้งหมดเก็บเป็น "สตางค์" (จำนวนเต็ม) เพื่อเลี่ยงปัญหาทศนิยมของ float
export const db = new Dexie('pos-db')

db.version(1).stores({
  categories: '++id, name',
  products: '++id, name, categoryId, &barcode, active',
  orders: '++id, createdAt, status',
  orderItems: '++id, orderId, productId',
  stockMovements: '++id, productId, createdAt, orderId',
})

// v2: พักบิล, พนักงาน, ลูกค้า/แต้ม, ซัพพลายเออร์/ซื้อเข้า
db.version(2).stores({
  products: '++id, name, categoryId, &barcode, active, supplierId',
  orders: '++id, createdAt, status, customerId, staffId',
  stockMovements: '++id, productId, createdAt, orderId, purchaseId',
  heldBills: '++id, createdAt',
  staff: '++id, name, role',
  customers: '++id, &phone, name',
  pointTx: '++id, customerId, createdAt, orderId',
  suppliers: '++id, name',
  purchases: '++id, createdAt, supplierId, status',
})

// v3: คิวรอส่งขึ้นคลาวด์ (เก็บแค่ "ตาราง:id" ที่เปลี่ยน ตอนส่งค่อยอ่านค่าล่าสุด)
db.version(3).stores({
  outbox: '&key',
})

// v4: หลายหน่วยขาย (บาร์โค้ดของแพ็ค/ลัง), กะและลิ้นชักเงินสด, โปรโมชั่น, ประวัติการแก้ไข
db.version(4).stores({
  products: '++id, name, categoryId, &barcode, active, supplierId, *unitBarcodes',
  orders: '++id, createdAt, status, customerId, staffId, shiftId',
  shifts: '++id, openedAt, status, deviceNo',
  promotions: '++id, active',
  auditLog: '++id, at, action',
})

/** ตารางทั้งหมด (ใช้ในการสำรอง/กู้คืนข้อมูล และซิงก์คลาวด์) */
export const ALL_TABLES = [
  'categories', 'products', 'orders', 'orderItems', 'stockMovements',
  'heldBills', 'staff', 'customers', 'pointTx', 'suppliers', 'purchases',
  'shifts', 'promotions', 'auditLog',
]
const SYNCED = new Set(ALL_TABLES)

// id ใหม่ทุกแถวมาจาก nextId() → ไม่ชนกับ id ที่เครื่องอื่นสร้าง
for (const t of ALL_TABLES) {
  db.table(t).hook('creating', function (primKey, obj) {
    if (primKey == null && obj.id == null) return nextId()
  })
}

// ฟังการเปลี่ยนแปลงในเครื่อง (ตัวซิงก์ใช้เพื่อส่งขึ้นคลาวด์เร็วๆ)
const localChangeListeners = new Set()
export const onLocalChange = (cb) => (localChangeListeners.add(cb), () => localChangeListeners.delete(cb))
let outboxSeq = 0
const newSeq = () => `${Date.now()}.${++outboxSeq}.${Math.random().toString(36).slice(2, 6)}`

/**
 * middleware: ทุกครั้งที่ตารางข้อมูลถูกแก้ (ตอนเชื่อมคลาวด์อยู่) จะบันทึก "ตาราง:id" ลง outbox
 * ใน transaction เดียวกัน → ไม่มีทางที่ข้อมูลเปลี่ยนแล้วลืมส่ง แม้ปิดแอปทันที
 * ข้อมูลที่ดึงมาจากคลาวด์ (transaction ที่ติดธง __remote) จะไม่ถูกส่งกลับขึ้นไปซ้ำ
 */
db.use({
  stack: 'dbcore',
  name: 'cloud-outbox',
  create(down) {
    return {
      ...down,
      transaction(stores, mode, options) {
        if (mode === 'readwrite' && !stores.includes('outbox') && stores.some((s) => SYNCED.has(s))) {
          stores = [...stores, 'outbox']
        }
        return down.transaction(stores, mode, options)
      },
      table(name) {
        const t = down.table(name)
        if (!SYNCED.has(name)) return t
        const pk = t.schema.primaryKey
        return {
          ...t,
          async mutate(req) {
            if (!isCloud() || Dexie.currentTransaction?.__remote) return t.mutate(req)
            let keys
            if (req.type === 'deleteRange') {
              const r = await t.query({ trans: req.trans, query: { index: pk, range: req.range }, values: false })
              keys = r.result
            }
            const res = await t.mutate(req)
            if (req.type === 'delete') keys = req.keys
            else if (req.type !== 'deleteRange') {
              const ks = res.results || req.keys || (req.values || []).map((v) => pk.extractKey?.(v))
              keys = ks.filter((k, i) => k != null && !res.failures?.[i])
            }
            if (keys?.length) {
              await down.table('outbox').mutate({
                type: 'put',
                trans: req.trans,
                values: keys.map((id) => ({ key: `${name}:${id}`, tbl: name, id, seq: newSeq() })),
              })
              queueMicrotask(() => localChangeListeners.forEach((l) => l()))
            }
            return res
          },
        }
      },
    }
  },
})

/** ใส่ "ตาราง:id" ลง outbox เอง (ใช้กับค่าตั้งค่าร้านที่อยู่นอก IndexedDB) */
export async function enqueue(tbl, id) {
  if (!isCloud()) return
  await db.outbox.put({ key: `${tbl}:${id}`, tbl, id, seq: newSeq() })
  localChangeListeners.forEach((l) => l())
}

/** ทำงานกับข้อมูลที่มาจากคลาวด์ โดยไม่ส่งกลับขึ้นไปอีก */
export function remoteTransaction(tables, fn) {
  return db.transaction('rw', [...tables, 'outbox'], (tx) => {
    tx.__remote = true
    return fn(tx)
  })
}

/**
 * สต็อกและแต้มคำนวณจาก "ความเคลื่อนไหว" (ผลรวม) เพื่อให้หลายเครื่องขายพร้อมกันแล้วยอดยังถูก
 * ก่อนเริ่มซิงก์ครั้งแรก เติมรายการ "ยอดยกมา" ให้ผลรวมเท่ากับยอดปัจจุบัน
 */
export async function rebalanceLocal() {
  await db.transaction('rw', db.products, db.stockMovements, db.customers, db.pointTx, async () => {
    const now = Date.now()
    const stockSum = new Map()
    await db.stockMovements.each((m) => stockSum.set(m.productId, (stockSum.get(m.productId) || 0) + (m.qty || 0)))
    for (const p of await db.products.toArray()) {
      const diff = (p.stock || 0) - (stockSum.get(p.id) || 0)
      if (diff) await db.stockMovements.add({ productId: p.id, createdAt: now, qty: diff, reason: 'opening' })
    }
    const ptSum = new Map()
    await db.pointTx.each((t) => ptSum.set(t.customerId, (ptSum.get(t.customerId) || 0) + (t.qty || 0)))
    for (const c of await db.customers.toArray()) {
      const diff = (c.points || 0) - (ptSum.get(c.id) || 0)
      if (diff) await db.pointTx.add({ customerId: c.id, createdAt: now, qty: diff, reason: 'opening' })
    }
  })
}

/** คำนวณสต็อก/แต้มใหม่จากความเคลื่อนไหว (เรียกใน transaction ของตัวซิงก์) */
export async function recompute(productIds, customerIds) {
  for (const id of productIds) {
    const p = await db.products.get(id)
    if (!p) continue
    let sum = 0
    await db.stockMovements.where('productId').equals(id).each((m) => (sum += m.qty || 0))
    if (sum !== p.stock) await db.products.update(id, { stock: sum })
  }
  for (const id of customerIds) {
    const c = await db.customers.get(id)
    if (!c) continue
    let sum = 0
    await db.pointTx.where('customerId').equals(id).each((t) => (sum += t.qty || 0))
    if (sum !== c.points) await db.customers.update(id, { points: sum })
  }
}


export class StockError extends Error {}

/** บันทึกประวัติการแก้ไข (เรียกได้ทั้งใน/นอก transaction ที่มีตาราง auditLog) */
export const auditEntry = (action, detail, staffName) => ({
  at: Date.now(), action, detail: detail || '', staffName: staffName ?? null, deviceName: getCloud().deviceName ?? null,
})

// แจ้งเมื่อสินค้าลดลงถึงจุดเตือนหลังขาย (ใช้ส่ง LINE)
const lowStockListeners = new Set()
export const onLowStock = (cb) => (lowStockListeners.add(cb), () => lowStockListeners.delete(cb))

/** จำนวนหน่วยย่อยของบรรทัดในตะกร้า/บิล (เช่น 2 แพ็ค x 6 = 12 ชิ้น) */
export const baseQty = (line) => line.qty * (line.unitQty || 1)

/** แต้มที่ได้จากยอดสุทธิ: ทุกๆ earnPer สตางค์ ได้ 1 แต้ม */
export const pointsFor = (total, earnPer) => (earnPer > 0 ? Math.floor(total / earnPer) : 0)

/**
 * บันทึกการขายใน transaction เดียว: ออร์เดอร์ + รายการ + ตัดสต็อก + แต้มลูกค้า
 * ถ้าขั้นใดล้มเหลว ทุกอย่างจะถูกย้อนกลับ
 */
export async function checkout({
  cart, discount, paid, method, vatRate, allowNegativeStock,
  staff = null, customerId = null, pointsRedeem = 0, points = null, // points: { enabled, earnPer, redeemValue }
  promos = [], shiftId = null, // promos: [{ id, name, amount }] ส่วนลดโปรโมชั่นที่คำนวณแล้ว
}) {
  const low = []
  const id = await db.transaction(
    'rw',
    [db.products, db.orders, db.orderItems, db.stockMovements, db.customers, db.pointTx, db.auditLog],
    async () => {
      const products = await db.products.bulkGet(cart.map((l) => l.productId))
      const need = new Map() // productId → จำนวนหน่วยย่อยที่ขายในบิลนี้
      products.forEach((p, i) => {
        if (!p) throw new StockError(`ไม่พบสินค้า "${cart[i].name}"`)
        need.set(p.id, (need.get(p.id) || 0) + baseQty(cart[i]))
      })
      if (!allowNegativeStock) {
        for (const p of products) {
          if (p.stock < need.get(p.id)) throw new StockError(`"${p.name}" เหลือ ${p.stock} ${p.unit || 'ชิ้น'} ไม่พอขาย ${need.get(p.id)} ${p.unit || 'ชิ้น'}`)
        }
      }

      const customer = customerId ? await db.customers.get(customerId) : null
      if (customerId && !customer) throw new StockError('ไม่พบข้อมูลลูกค้า')
      const usePoints = points?.enabled && customer ? pointsRedeem : 0
      if (usePoints > (customer?.points || 0)) throw new StockError(`ลูกค้ามีแต้มไม่พอ (มี ${customer.points} แต้ม)`)

      const subtotal = cart.reduce((s, l) => s + l.price * l.qty, 0)
      const promoDiscount = Math.min(promos.reduce((s, p) => s + p.amount, 0), subtotal)
      const pointDiscount = Math.min(usePoints * (points?.redeemValue || 0), Math.max(0, subtotal - promoDiscount - discount))
      const total = Math.max(0, subtotal - promoDiscount - discount - pointDiscount)
      // ราคาขายรวม VAT แล้ว (แบบที่ร้านไทยใช้ทั่วไป) จึงถอด VAT ออกมาแสดง
      const vat = vatRate > 0 ? Math.round((total * vatRate) / (100 + vatRate)) : 0
      const pointsEarned = points?.enabled && customer ? pointsFor(total, points.earnPer) : 0
      const now = Date.now()

      const orderId = await db.orders.add({
        createdAt: now,
        subtotal,
        discount,
        promoDiscount,
        promos,
        pointDiscount,
        total,
        vat,
        vatRate,
        paid,
        change: Math.max(0, paid - total),
        method,
        status: 'paid',
        shiftId,
        staffId: staff?.id ?? null,
        staffName: staff?.name ?? null,
        customerId: customer?.id ?? null,
        customerName: customer?.name ?? null,
        pointsRedeemed: usePoints,
        pointsEarned,
        pointsBalance: customer ? customer.points - usePoints + pointsEarned : null,
      })

      await db.orderItems.bulkAdd(
        cart.map((l, i) => ({
          orderId, productId: l.productId, name: l.name, price: l.price, qty: l.qty,
          unitName: l.unitName || null, unitQty: l.unitQty || 1,
          // เก็บต้นทุน (ต่อหน่วยที่ขาย) ณ เวลาขาย เพื่อคำนวณกำไรย้อนหลังได้ถูกต้อง
          cost: (products[i].cost || 0) * (l.unitQty || 1),
        })),
      )
      for (let i = 0; i < cart.length; i++) {
        await db.stockMovements.add({ productId: products[i].id, createdAt: now, qty: -baseQty(cart[i]), reason: 'sale', orderId })
      }
      for (const p of new Map(products.map((p) => [p.id, p])).values()) {
        const after = p.stock - need.get(p.id)
        await db.products.update(p.id, { stock: after })
        if (p.active && p.stock > (p.lowStock || 0) && after <= (p.lowStock || 0)) low.push({ ...p, stock: after })
      }
      if (discount > 0) {
        await db.auditLog.add(auditEntry('discount', `ส่วนลดท้ายบิล ฿${(discount / 100).toFixed(2)} (ยอด ฿${(subtotal / 100).toFixed(2)})`, staff?.name))
      }

      if (customer && (usePoints || pointsEarned)) {
        await db.customers.update(customer.id, {
          points: customer.points - usePoints + pointsEarned,
          lastVisitAt: now,
          totalSpent: (customer.totalSpent || 0) + total,
        })
        if (usePoints) await db.pointTx.add({ customerId: customer.id, createdAt: now, qty: -usePoints, reason: 'redeem', orderId })
        if (pointsEarned) await db.pointTx.add({ customerId: customer.id, createdAt: now, qty: pointsEarned, reason: 'earn', orderId })
      } else if (customer) {
        await db.customers.update(customer.id, { lastVisitAt: now, totalSpent: (customer.totalSpent || 0) + total })
      }
      return orderId
    },
  )
  if (low.length) lowStockListeners.forEach((l) => l(low))
  return id
}

/** ยกเลิกบิล: คืนสต็อก คืนแต้ม และเปลี่ยนสถานะ (ไม่ลบ เพื่อเก็บประวัติ) */
export async function voidOrder(orderId, staff = null) {
  return db.transaction(
    'rw',
    [db.products, db.orders, db.orderItems, db.stockMovements, db.customers, db.pointTx, db.auditLog],
    async () => {
      const order = await db.orders.get(orderId)
      if (!order || order.status === 'void') return
      const items = await db.orderItems.where({ orderId }).toArray()
      const now = Date.now()
      for (const it of items) {
        const p = await db.products.get(it.productId)
        const q = baseQty(it)
        if (p) await db.products.update(p.id, { stock: p.stock + q })
        await db.stockMovements.add({ productId: it.productId, createdAt: now, qty: q, reason: 'void', orderId })
      }
      if (order.customerId) {
        const c = await db.customers.get(order.customerId)
        if (c) {
          const delta = (order.pointsRedeemed || 0) - (order.pointsEarned || 0)
          await db.customers.update(c.id, { points: c.points + delta, totalSpent: Math.max(0, (c.totalSpent || 0) - order.total) })
          if (delta) await db.pointTx.add({ customerId: c.id, createdAt: now, qty: delta, reason: 'void', orderId })
        }
      }
      await db.orders.update(orderId, { status: 'void', voidedAt: now, voidedBy: staff?.name ?? null })
      await db.auditLog.add(auditEntry('order-void', `ยกเลิกบิล #${shortId(orderId)} ยอด ฿${(order.total / 100).toFixed(2)}`, staff?.name))
    },
  )
}

/** ปรับสต็อก (รับของเข้า / นับสต็อกใหม่) */
export async function adjustStock(productId, delta, reason) {
  return db.transaction('rw', db.products, db.stockMovements, async () => {
    const p = await db.products.get(productId)
    if (!p) return
    await db.products.update(productId, { stock: p.stock + delta })
    await db.stockMovements.add({ productId, createdAt: Date.now(), qty: delta, reason })
  })
}

/**
 * บันทึกการรับของจากซัพพลายเออร์: เพิ่มสต็อก + ปรับต้นทุนเป็นค่าเฉลี่ยถ่วงน้ำหนัก
 * items: [{ productId, name, qty, cost }] (cost = ต้นทุนต่อหน่วย หน่วยสตางค์)
 */
export async function receivePurchase({ supplierId, supplierName, items, note, staff, updateCost = true }) {
  return db.transaction('rw', db.products, db.purchases, db.stockMovements, async () => {
    const now = Date.now()
    const total = items.reduce((s, i) => s + i.qty * i.cost, 0)
    const purchaseId = await db.purchases.add({
      createdAt: now, supplierId: supplierId ?? null, supplierName: supplierName ?? null,
      items, total, note: note || '', status: 'received', staffName: staff?.name ?? null,
    })
    for (const it of items) {
      const p = await db.products.get(it.productId)
      if (!p) continue
      const patch = { stock: p.stock + it.qty }
      if (updateCost) {
        const oldQty = Math.max(0, p.stock)
        patch.cost = oldQty > 0 ? Math.round((oldQty * (p.cost || 0) + it.qty * it.cost) / (oldQty + it.qty)) : it.cost
      }
      if (supplierId && !p.supplierId) patch.supplierId = supplierId
      await db.products.update(p.id, patch)
      await db.stockMovements.add({ productId: p.id, createdAt: now, qty: it.qty, reason: 'purchase', purchaseId })
    }
    return purchaseId
  })
}

/** ยกเลิกใบรับของ: หักสต็อกที่เคยรับเข้าออก (ไม่ย้อนต้นทุน เพราะอาจมีการขายไปแล้ว) */
export async function voidPurchase(purchaseId) {
  return db.transaction('rw', db.products, db.purchases, db.stockMovements, async () => {
    const pu = await db.purchases.get(purchaseId)
    if (!pu || pu.status === 'void') return
    const now = Date.now()
    for (const it of pu.items) {
      const p = await db.products.get(it.productId)
      if (p) await db.products.update(p.id, { stock: p.stock - it.qty })
      await db.stockMovements.add({ productId: it.productId, createdAt: now, qty: -it.qty, reason: 'purchase-void', purchaseId })
    }
    await db.purchases.update(purchaseId, { status: 'void', voidedAt: now })
  })
}

/** ปรับแต้มลูกค้าด้วยมือ (เช่น ชดเชย / แก้ไข) */
export async function adjustPoints(customerId, delta, note) {
  return db.transaction('rw', db.customers, db.pointTx, async () => {
    const c = await db.customers.get(customerId)
    if (!c) return
    await db.customers.update(customerId, { points: c.points + delta })
    await db.pointTx.add({ customerId, createdAt: Date.now(), qty: delta, reason: 'adjust', note })
  })
}

/** ใส่ข้อมูลตัวอย่างครั้งแรก เพื่อให้ลองใช้ได้ทันที */
export async function seedIfEmpty() {
  if ((await db.products.count()) > 0) return
  await db.transaction('rw', db.categories, db.products, async () => {
    const drinks = await db.categories.add({ name: 'เครื่องดื่ม' })
    const snacks = await db.categories.add({ name: 'ขนม' })
    const daily = await db.categories.add({ name: 'ของใช้' })
    const p = (name, categoryId, baht, costBaht, stock) => ({
      name, categoryId, price: baht * 100, cost: costBaht * 100, stock, lowStock: 5, active: 1,
      barcode: undefined,
    })
    await db.products.bulkAdd([
      p('น้ำดื่ม 600ml', drinks, 7, 4, 48),
      p('โค้ก 325ml', drinks, 15, 11, 24),
      p('กาแฟกระป๋อง', drinks, 15, 10, 3),
      p('ชาเขียวขวด', drinks, 20, 14, 12),
      p('มันฝรั่งทอด', snacks, 20, 14, 20),
      p('ขนมปังแผ่น', snacks, 25, 18, 8),
      p('ลูกอม', snacks, 1, 0.5, 100),
      p('มาม่า', daily, 7, 5, 60),
      p('สบู่ก้อน', daily, 15, 10, 10),
      p('ทิชชู่', daily, 25, 18, 2),
    ])
  })
}
