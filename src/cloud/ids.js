import { getCloud } from './state'

/*
 * id ที่ไม่ชนกันข้ามเครื่อง: id = เลขเครื่อง × 2^40 + ลำดับในเครื่อง
 * - เครื่องที่ใช้แบบเครื่องเดียว / เครื่องที่สร้างร้าน = เลขเครื่อง 0 → id 1, 2, 3 … (เหมือนเดิม)
 * - เครื่องที่เข้าร่วมร้านทีหลัง = เลขเครื่อง 1, 2, … → id เริ่มที่ 1,099,511,627,776 …
 * ยังเป็นตัวเลขธรรมดา (ไม่เกิน 2^53) โค้ดเดิมที่ใช้ id เป็นตัวเลขจึงทำงานได้ตามเดิม
 */
export const DEVICE_SHIFT = 2 ** 40

let base = 0
let counter = 0
// ลำดับล่าสุดเก็บใน Local Storage ด้วย กันชนกันเมื่อเปิดแอปหลายแท็บในเครื่องเดียว
const LS = 'pos-id-counter'
const stored = () => {
  const [b, n] = (localStorage.getItem(LS) || '').split(':').map(Number)
  return b === base ? n || 0 : 0
}

/** หาลำดับล่าสุดของเครื่องนี้จากข้อมูลที่มีอยู่ (เรียกตอนเปิดแอป / เปลี่ยนเลขเครื่อง / กู้คืนข้อมูล) */
export async function initIds(db, tables) {
  const deviceNo = getCloud().deviceNo || 0
  base = deviceNo * DEVICE_SHIFT
  let max = 0
  for (const t of tables) {
    const last = await db.table(t).where(':id').between(base, base + DEVICE_SHIFT, true, false).last()
    if (last) max = Math.max(max, (last.id ?? 0) - base)
  }
  counter = Math.max(max, stored())
  localStorage.setItem(LS, `${base}:${counter}`)
}

export function nextId() {
  counter = Math.max(counter, stored()) + 1
  localStorage.setItem(LS, `${base}:${counter}`)
  return base + counter
}

/** เลขที่แสดงให้คนอ่าน: เครื่อง 0 → "000123", เครื่องอื่น → "2-00045" */
export function shortId(id) {
  if (id == null) return ''
  const d = Math.floor(id / DEVICE_SHIFT)
  const n = id - d * DEVICE_SHIFT
  return d ? `${d}-${String(n).padStart(5, '0')}` : String(n).padStart(6, '0')
}
