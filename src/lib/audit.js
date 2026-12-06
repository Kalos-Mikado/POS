import { auditEntry, db } from '../db/db'
import { getCurrentStaffId } from '../hooks/useStaff'

/** ชื่อกิจกรรมที่แสดงในหน้า "ประวัติการแก้ไข" */
export const AUDIT_ACTIONS = {
  'order-void': '🧾 ยกเลิกบิล',
  discount: '🏷️ ให้ส่วนลด',
  price: '💲 เปลี่ยนราคา/ต้นทุน',
  'product-add': '➕ เพิ่มสินค้า',
  'product-delete': '🗑️ ลบ/ซ่อนสินค้า',
  stock: '📦 ปรับสต็อก',
  'purchase-void': '📥 ยกเลิกใบรับของ',
  points: '⭐ ปรับแต้มลูกค้า',
  'customer-delete': '👤 ลบลูกค้า',
  staff: '🔐 พนักงาน / PIN',
  settings: '⚙️ ตั้งค่า',
  shift: '💰 กะและลิ้นชัก',
  promo: '🎁 โปรโมชั่น',
  data: '💾 ข้อมูล',
}

/** บันทึกว่าใครทำอะไร (เรียกหลังทำรายการสำเร็จ) */
export async function logAudit(action, detail) {
  try {
    const id = getCurrentStaffId()
    const staff = id ? await db.staff.get(id) : null
    await db.auditLog.add(auditEntry(action, detail, staff?.name))
  } catch (err) {
    console.warn('audit', err)
  }
}
