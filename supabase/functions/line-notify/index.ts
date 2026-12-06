// EasyPOS: ส่งข้อความแจ้งเตือนเข้า LINE Official Account ของร้าน (broadcast ถึงทุกคนที่เป็นเพื่อนกับ OA)
// วิธีติดตั้ง: Supabase Dashboard → Edge Functions → Deploy a new function → Via Editor
//   ชื่อ: line-notify → วางโค้ดนี้ → Deploy → เข้าไปที่ฟังก์ชัน → Details → ปิด "Verify JWT" → Save
//   (ฟังก์ชันตรวจตัวตนร้านเองด้วย getUser ด้านล่าง)
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  const auth = req.headers.get('Authorization') ?? ''
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  })
  const { data: userData, error: userError } = await supabase.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
  if (userError || !userData.user) return json({ error: 'ยังไม่ได้เข้าสู่ระบบร้าน' }, 401)

  // RLS ให้ร้านอ่านได้เฉพาะ token ของตัวเอง
  const { data: cfg } = await supabase.from('line_config').select('token').maybeSingle()
  if (!cfg?.token) return json({ error: 'ยังไม่ได้ใส่ Channel access token ของ LINE' }, 400)

  let text = ''
  try {
    text = String((await req.json()).text ?? '').trim()
  } catch {
    return json({ error: 'ข้อมูลไม่ถูกต้อง' }, 400)
  }
  if (!text) return json({ error: 'ไม่มีข้อความ' }, 400)

  const res = await fetch('https://api.line.me/v2/bot/message/broadcast', {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ type: 'text', text: text.slice(0, 4900) }] }),
  })
  if (!res.ok) {
    const detail = await res.text()
    const msg =
      res.status === 401 ? 'Channel access token ไม่ถูกต้อง' : res.status === 429 ? 'ส่งเกินโควตาของ LINE เดือนนี้แล้ว' : `LINE ตอบกลับ ${res.status}`
    return json({ error: msg, detail }, 502)
  }
  return json({ ok: true })
})
