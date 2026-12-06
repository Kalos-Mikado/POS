import { db, onLowStock } from '../db/db'
import { baht, dateOnly, startOfDay } from './format'
import { getSettings } from '../hooks/useSettings'
import { isCloud } from '../cloud/state'
import { sb } from '../cloud/supabase'

/*
 * แจ้งเตือนผ่าน LINE Official Account (Messaging API แบบ broadcast = ส่งถึงทุกคนที่เป็นเพื่อนกับ OA)
 * แอปเรียก Supabase Edge Function "line-notify" ซึ่งเก็บ token ไว้ฝั่งเซิร์ฟเวอร์ (ใช้ได้เฉพาะร้านที่เปิดซิงก์คลาวด์)
 */

export const lineReady = () => isCloud() && getSettings().lineEnabled

export async function sendLine(text) {
  if (!isCloud()) throw new Error('ต้องเปิด "ใช้หลายเครื่อง (ซิงก์คลาวด์)" ก่อน')
  const client = await sb()
  const { data, error } = await client.functions.invoke('line-notify', { body: { text } })
  if (error) {
    let msg = error.message
    try {
      msg = (await error.context?.json())?.error || msg
    } catch {
      /* ใช้ข้อความเดิม */
    }
    throw new Error(msg)
  }
  return data
}

/** บันทึก Channel access token ของร้าน (อ่านกลับจากหน้าแอปไม่ได้ เก็บไว้ที่เซิร์ฟเวอร์) */
export async function saveLineToken(token) {
  const client = await sb()
  const { error } = await client.from('line_config').upsert({ token: token.trim(), updated_at: new Date().toISOString() }, { onConflict: 'shop_id' })
  if (error) throw new Error(error.message)
}

export async function hasLineToken() {
  const client = await sb()
  const { data, error } = await client.from('line_config').select('updated_at').maybeSingle()
  if (error) throw new Error(error.message)
  return !!data
}

let started = false
/** เริ่มฟังเหตุการณ์ที่ต้องแจ้ง LINE (เรียกครั้งเดียวตอนเปิดแอป) */
export function startLineAlerts() {
  if (started) return
  started = true
  onLowStock((items) => {
    const s = getSettings()
    if (!lineReady() || !s.lineLowStock) return
    const lines = items.map((p) => `• ${p.name} เหลือ ${p.stock} ${p.unit || 'ชิ้น'}`)
    sendLine(`⚠️ สินค้าใกล้หมด (${s.shopName})\n${lines.join('\n')}`).catch((e) => console.warn('line', e))
  })
}

/** ข้อความสรุปยอดขายวันนี้ (ทุกเครื่องรวมกัน) */
export async function todaySummaryText() {
  const from = startOfDay()
  const orders = await db.orders.where('createdAt').between(from, from + 86400000, true, false).toArray()
  const paid = orders.filter((o) => o.status === 'paid')
  const sum = (arr) => arr.reduce((s, o) => s + o.total, 0)
  const items = await db.orderItems.where('orderId').anyOf(paid.map((o) => o.id)).toArray()
  const cost = items.reduce((s, i) => s + (i.cost || 0) * i.qty, 0)
  const top = Object.values(
    items.reduce((m, i) => {
      m[i.productId] ??= { name: i.name, amount: 0 }
      m[i.productId].amount += i.price * i.qty
      return m
    }, {}),
  )
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 3)
  return [
    `📊 สรุปยอดวันนี้ ${getSettings().shopName} (${dateOnly(from)})`,
    `ยอดขาย ฿${baht(sum(paid))} (${paid.length} บิล)`,
    `• เงินสด ฿${baht(sum(paid.filter((o) => o.method === 'cash')))}`,
    `• โอน/พร้อมเพย์ ฿${baht(sum(paid.filter((o) => o.method !== 'cash')))}`,
    `กำไรขั้นต้น ฿${baht(sum(paid) - cost)}`,
    orders.length > paid.length ? `ยกเลิก ${orders.length - paid.length} บิล` : null,
    top.length ? `\nขายดี: ${top.map((t, i) => `${i + 1}. ${t.name}`).join('  ')}` : null,
  ]
    .filter(Boolean)
    .join('\n')
}
