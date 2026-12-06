import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { getCloud } from '../cloud/state'
import { baht, dateTime } from './format'
import { logAudit } from './audit'

/*
 * กะ = ช่วงเวลาที่ลิ้นชักเงินสดของ "เครื่องนี้" เปิดใช้
 * เปิดกะ: ใส่เงินทอนตั้งต้น → ขาย (บิลเงินสดผูกกับกะ) → นำเงินเข้า/ออกระหว่างกะ → ปิดกะ: นับเงินจริง
 * เงินที่ควรมี = เงินตั้งต้น + ขายเงินสด + นำเข้า − นำออก
 */

const myDevice = () => getCloud().deviceNo || 0

/** กะที่เปิดอยู่ของเครื่องนี้ (null = ยังไม่เปิด, undefined = กำลังโหลด) */
export function useCurrentShift() {
  return useLiveQuery(
    async () => (await db.shifts.where('status').equals('open').filter((s) => (s.deviceNo || 0) === myDevice()).first()) || null,
    [],
  )
}

export async function openShift({ openingCash, staffName }) {
  const existing = await db.shifts.where('status').equals('open').filter((s) => (s.deviceNo || 0) === myDevice()).first()
  if (existing) return existing.id
  const id = await db.shifts.add({
    status: 'open',
    openedAt: Date.now(),
    openedBy: staffName ?? null,
    openingCash,
    cashMoves: [],
    deviceNo: myDevice(),
    deviceName: getCloud().deviceName ?? null,
  })
  logAudit('shift', `เปิดกะ เงินทอนตั้งต้น ฿${baht(openingCash)}`)
  return id
}

/** นำเงินเข้า (+) / ออก (−) ลิ้นชักระหว่างกะ เช่น แลกเหรียญ จ่ายค่าน้ำแข็ง */
export async function addCashMove(shiftId, { amount, note, staffName }) {
  await db.transaction('rw', db.shifts, async () => {
    const s = await db.shifts.get(shiftId)
    if (!s || s.status !== 'open') return
    await db.shifts.update(shiftId, { cashMoves: [...(s.cashMoves || []), { at: Date.now(), amount, note: note || '', by: staffName ?? null }] })
  })
  logAudit('shift', `${amount >= 0 ? 'นำเงินเข้า' : 'นำเงินออก'} ฿${baht(Math.abs(amount))}${note ? ` (${note})` : ''}`)
}

/** สรุปตัวเลขของกะ (ใช้ทั้งระหว่างกะและตอนปิด) */
export async function shiftSummary(shift) {
  const orders = await db.orders.where('shiftId').equals(shift.id).toArray()
  const paid = orders.filter((o) => o.status === 'paid')
  const sum = (arr) => arr.reduce((s, o) => s + o.total, 0)
  const cashSales = sum(paid.filter((o) => o.method === 'cash'))
  const transferSales = sum(paid.filter((o) => o.method !== 'cash'))
  const cashIn = (shift.cashMoves || []).filter((m) => m.amount > 0).reduce((s, m) => s + m.amount, 0)
  const cashOut = -(shift.cashMoves || []).filter((m) => m.amount < 0).reduce((s, m) => s + m.amount, 0)
  const discounts = paid.reduce((s, o) => s + (o.discount || 0) + (o.promoDiscount || 0) + (o.pointDiscount || 0), 0)
  return {
    bills: paid.length,
    voids: orders.length - paid.length,
    sales: cashSales + transferSales,
    cashSales,
    transferSales,
    cashIn,
    cashOut,
    discounts,
    expectedCash: shift.openingCash + cashSales + cashIn - cashOut,
  }
}

export async function closeShift(shiftId, { countedCash, note, staffName }) {
  const shift = await db.shifts.get(shiftId)
  if (!shift || shift.status !== 'open') return null
  const sum = await shiftSummary(shift)
  const patch = {
    status: 'closed',
    closedAt: Date.now(),
    closedBy: staffName ?? null,
    countedCash,
    note: note || '',
    ...sum,
    diff: countedCash - sum.expectedCash,
  }
  await db.shifts.update(shiftId, patch)
  logAudit('shift', `ปิดกะ ยอดขาย ฿${baht(sum.sales)} เงินสดนับได้ ฿${baht(countedCash)} (${patch.diff === 0 ? 'ตรง' : patch.diff > 0 ? `เกิน ฿${baht(patch.diff)}` : `ขาด ฿${baht(-patch.diff)}`})`)
  return { ...shift, ...patch }
}

/** ข้อความสรุปกะ (ใช้ส่ง LINE) */
export function shiftText(shopName, s) {
  const diff = s.diff === 0 ? 'ตรง ✅' : s.diff > 0 ? `เกิน ฿${baht(s.diff)}` : `ขาด ฿${baht(-s.diff)} ⚠️`
  return [
    `📊 ปิดกะ ${shopName}`,
    `${s.deviceName ? `เครื่อง: ${s.deviceName}\n` : ''}เวลา: ${dateTime(s.openedAt)} – ${dateTime(s.closedAt)}`,
    `ปิดโดย: ${s.closedBy || '-'}`,
    '',
    `ยอดขาย ฿${baht(s.sales)} (${s.bills} บิล)`,
    `• เงินสด ฿${baht(s.cashSales)}`,
    `• โอน/พร้อมเพย์ ฿${baht(s.transferSales)}`,
    s.voids ? `ยกเลิก ${s.voids} บิล` : null,
    '',
    `เงินในลิ้นชักควรมี ฿${baht(s.expectedCash)}`,
    `นับได้ ฿${baht(s.countedCash)} → ${diff}`,
    s.note ? `หมายเหตุ: ${s.note}` : null,
  ]
    .filter((l) => l != null)
    .join('\n')
}
