// โหลด Supabase เฉพาะตอนใช้คลาวด์ (ร้านที่ใช้เครื่องเดียวไม่ต้องโหลดโค้ดส่วนนี้)
const URL = import.meta.env.VITE_SUPABASE_URL
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY

/** ตั้งค่า Supabase ไว้ในตอน build แล้วหรือยัง */
export const cloudAvailable = Boolean(URL && KEY)

let client
export async function sb() {
  if (!cloudAvailable) throw new Error('ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์คลาวด์')
  if (!client) {
    const { createClient } = await import('@supabase/supabase-js')
    client = createClient(URL, KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'pos-cloud-auth' },
    })
  }
  return client
}

/** รหัสร้าน → อีเมลภายในของบัญชีร้าน (ไม่มีการส่งอีเมลจริง) */
export const shopEmail = (code) => `shop-${code}@easypos-th.vercel.app`

export const normShopCode = (s) => s.trim().toLowerCase()
export const isValidShopCode = (s) => /^[a-z0-9][a-z0-9-]{3,29}$/.test(s)
