import Dexie from 'dexie'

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

/** ตารางทั้งหมด (ใช้ในการสำรอง/กู้คืนข้อมูล) */
export const ALL_TABLES = [
  'categories', 'products', 'orders', 'orderItems', 'stockMovements',
  'heldBills', 'staff', 'customers', 'pointTx', 'suppliers', 'purchases',
]

export class StockError extends Error {}

/** แต้มที่ได้จากยอดสุทธิ: ทุกๆ earnPer สตางค์ ได้ 1 แต้ม */
export const pointsFor = (total, earnPer) => (earnPer > 0 ? Math.floor(total / earnPer) : 0)

/**
 * บันทึกการขายใน transaction เดียว: ออร์เดอร์ + รายการ + ตัดสต็อก + แต้มลูกค้า
 * ถ้าขั้นใดล้มเหลว ทุกอย่างจะถูกย้อนกลับ
 */
export async function checkout({
  cart, discount, paid, method, vatRate, allowNegativeStock,
  staff = null, customerId = null, pointsRedeem = 0, points = null, // points: { enabled, earnPer, redeemValue }
}) {
  return db.transaction(
    'rw',
    [db.products, db.orders, db.orderItems, db.stockMovements, db.customers, db.pointTx],
    async () => {
      const products = await db.products.bulkGet(cart.map((l) => l.productId))
      products.forEach((p, i) => {
        if (!p) throw new StockError(`ไม่พบสินค้า "${cart[i].name}"`)
        if (!allowNegativeStock && p.stock < cart[i].qty) {
          throw new StockError(`"${p.name}" เหลือ ${p.stock} ชิ้น ไม่พอขาย ${cart[i].qty} ชิ้น`)
        }
      })

      const customer = customerId ? await db.customers.get(customerId) : null
      if (customerId && !customer) throw new StockError('ไม่พบข้อมูลลูกค้า')
      const usePoints = points?.enabled && customer ? pointsRedeem : 0
      if (usePoints > (customer?.points || 0)) throw new StockError(`ลูกค้ามีแต้มไม่พอ (มี ${customer.points} แต้ม)`)

      const subtotal = cart.reduce((s, l) => s + l.price * l.qty, 0)
      const pointDiscount = Math.min(usePoints * (points?.redeemValue || 0), Math.max(0, subtotal - discount))
      const total = Math.max(0, subtotal - discount - pointDiscount)
      // ราคาขายรวม VAT แล้ว (แบบที่ร้านไทยใช้ทั่วไป) จึงถอด VAT ออกมาแสดง
      const vat = vatRate > 0 ? Math.round((total * vatRate) / (100 + vatRate)) : 0
      const pointsEarned = points?.enabled && customer ? pointsFor(total, points.earnPer) : 0
      const now = Date.now()

      const orderId = await db.orders.add({
        createdAt: now,
        subtotal,
        discount,
        pointDiscount,
        total,
        vat,
        vatRate,
        paid,
        change: Math.max(0, paid - total),
        method,
        status: 'paid',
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
          cost: products[i].cost || 0, // เก็บต้นทุน ณ เวลาขาย เพื่อคำนวณกำไรย้อนหลังได้ถูกต้อง
        })),
      )
      for (let i = 0; i < cart.length; i++) {
        const p = products[i]
        await db.products.update(p.id, { stock: p.stock - cart[i].qty })
        await db.stockMovements.add({ productId: p.id, createdAt: now, qty: -cart[i].qty, reason: 'sale', orderId })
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
}

/** ยกเลิกบิล: คืนสต็อก คืนแต้ม และเปลี่ยนสถานะ (ไม่ลบ เพื่อเก็บประวัติ) */
export async function voidOrder(orderId, staff = null) {
  return db.transaction(
    'rw',
    [db.products, db.orders, db.orderItems, db.stockMovements, db.customers, db.pointTx],
    async () => {
      const order = await db.orders.get(orderId)
      if (!order || order.status === 'void') return
      const items = await db.orderItems.where({ orderId }).toArray()
      const now = Date.now()
      for (const it of items) {
        const p = await db.products.get(it.productId)
        if (p) await db.products.update(p.id, { stock: p.stock + it.qty })
        await db.stockMovements.add({ productId: it.productId, createdAt: now, qty: it.qty, reason: 'void', orderId })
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
