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

export class StockError extends Error {}

/**
 * บันทึกการขายใน transaction เดียว: สร้างออร์เดอร์ + รายการ + ตัดสต็อก
 * ถ้าขั้นใดล้มเหลว ทุกอย่างจะถูกย้อนกลับ
 */
export async function checkout({ cart, discount, paid, method, vatRate, allowNegativeStock }) {
  return db.transaction('rw', db.products, db.orders, db.orderItems, db.stockMovements, async () => {
    const products = await db.products.bulkGet(cart.map((l) => l.productId))
    products.forEach((p, i) => {
      if (!p) throw new StockError(`ไม่พบสินค้า "${cart[i].name}"`)
      if (!allowNegativeStock && p.stock < cart[i].qty) {
        throw new StockError(`"${p.name}" เหลือ ${p.stock} ชิ้น ไม่พอขาย ${cart[i].qty} ชิ้น`)
      }
    })

    const subtotal = cart.reduce((s, l) => s + l.price * l.qty, 0)
    const total = Math.max(0, subtotal - discount)
    // ราคาขายรวม VAT แล้ว (แบบที่ร้านไทยใช้ทั่วไป) จึงถอด VAT ออกมาแสดง
    const vat = vatRate > 0 ? Math.round((total * vatRate) / (100 + vatRate)) : 0
    const now = Date.now()

    const orderId = await db.orders.add({
      createdAt: now,
      subtotal,
      discount,
      total,
      vat,
      vatRate,
      paid,
      change: Math.max(0, paid - total),
      method,
      status: 'paid',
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
      await db.stockMovements.add({
        productId: p.id, createdAt: now, qty: -cart[i].qty, reason: 'sale', orderId,
      })
    }
    return orderId
  })
}

/** ยกเลิกบิล: คืนสต็อกและเปลี่ยนสถานะ (ไม่ลบ เพื่อเก็บประวัติ) */
export async function voidOrder(orderId) {
  return db.transaction('rw', db.products, db.orders, db.orderItems, db.stockMovements, async () => {
    const order = await db.orders.get(orderId)
    if (!order || order.status === 'void') return
    const items = await db.orderItems.where({ orderId }).toArray()
    const now = Date.now()
    for (const it of items) {
      const p = await db.products.get(it.productId)
      if (p) await db.products.update(p.id, { stock: p.stock + it.qty })
      await db.stockMovements.add({
        productId: it.productId, createdAt: now, qty: it.qty, reason: 'void', orderId,
      })
    }
    await db.orders.update(orderId, { status: 'void', voidedAt: now })
  })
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
