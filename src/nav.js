// รายการหน้าทั้งหมดของแอป (ใช้ทั้งแถบเมนูและหน้า "เมนู")
export const PAGES = [
  { to: '/', label: 'ขาย', icon: '🛒', group: 'sell', main: true, desc: 'ขายสินค้า รับเงิน พิมพ์ใบเสร็จ' },
  { to: '/orders', label: 'บิล', icon: '🧾', group: 'sell', main: true, desc: 'บิลย้อนหลัง พิมพ์ซ้ำ ยกเลิกบิล' },
  { to: '/shifts', label: 'กะ / ลิ้นชัก', short: 'กะ', icon: '💰', group: 'sell', desc: 'เปิด–ปิดกะ นับเงินในลิ้นชัก' },
  { to: '/products', label: 'สินค้า', icon: '📦', group: 'stock', main: true, desc: 'สินค้า ราคา สต็อก หน่วยขาย' },
  { to: '/purchases', label: 'ซื้อเข้า', icon: '📥', group: 'stock', desc: 'รับของจากซัพพลายเออร์ แนะนำสั่งซื้อ' },
  { to: '/promotions', label: 'โปรโมชั่น', short: 'โปร', icon: '🎁', group: 'stock', desc: 'ซื้อ X แถม Y · ลด % · เหมาจำนวน' },
  { to: '/customers', label: 'ลูกค้า', icon: '👥', group: 'people', main: true, desc: 'สมาชิกและแต้มสะสม' },
  { to: '/reports', label: 'สรุปยอด', short: 'สรุป', icon: '📊', group: 'report', desc: 'ยอดขาย กำไร สินค้าขายดี' },
  { to: '/audit', label: 'ประวัติการแก้ไข', short: 'ประวัติ', icon: '🕵️', group: 'report', desc: 'ใครยกเลิกบิล แก้ราคา ปรับสต็อก' },
  { to: '/settings', label: 'ตั้งค่า', icon: '⚙️', group: 'system', desc: 'ข้อมูลร้าน ชำระเงิน พนักงาน LINE' },
]

export const GROUPS = {
  sell: 'งานขาย',
  stock: 'สินค้าและสต็อก',
  people: 'ลูกค้า',
  report: 'รายงาน',
  system: 'ระบบ',
}
