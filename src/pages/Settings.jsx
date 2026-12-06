import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useSettings } from '../hooks/useSettings'
import { exportBackup, importBackup, requestPersistence } from '../lib/backup'
import { isValidPromptPayId } from '../lib/promptpay'
import { dateTime } from '../lib/format'
import { logAudit } from '../lib/audit'
import { hasLineToken, saveLineToken, sendLine, todaySummaryText } from '../lib/line'
import PromptPayQR from '../components/PromptPayQR'
import StaffSettings from '../components/StaffSettings'
import PageHeader, { Section } from '../components/PageHeader'
import CloudSettings, { useCloud } from '../cloud/CloudSettings'
import { cloudAvailable } from '../cloud/supabase'
import { initIds } from '../cloud/ids'
import { ALL_TABLES, db } from '../db/db'

const GROUPS = [
  { id: 'shop', icon: '🏪', title: 'ร้านและใบเสร็จ', desc: 'ชื่อร้าน ที่อยู่ ขนาดกระดาษ' },
  { id: 'sale', icon: '🛒', title: 'การขาย', desc: 'VAT สต็อกติดลบ บังคับเปิดกะ' },
  { id: 'pay', icon: '📱', title: 'พร้อมเพย์', desc: 'เบอร์รับเงินสำหรับ QR' },
  { id: 'points', icon: '⭐', title: 'สมาชิกและแต้ม', desc: 'อัตราสะสมและแลกแต้ม' },
  { id: 'staff', icon: '🔐', title: 'พนักงานและ PIN', desc: 'ใครเข้าหน้าไหนได้บ้าง' },
  { id: 'cloud', icon: '☁️', title: 'ใช้หลายเครื่อง', desc: 'รหัสร้าน ซิงก์ข้อมูล', cloud: true },
  { id: 'line', icon: '💬', title: 'แจ้งเตือน LINE', desc: 'สรุปยอด สินค้าใกล้หมด', cloud: true },
  { id: 'backup', icon: '💾', title: 'สำรองข้อมูล', desc: 'ดาวน์โหลด / กู้คืนไฟล์' },
].filter((g) => !g.cloud || cloudAvailable)

export default function Settings() {
  const [params, setParams] = useSearchParams()
  const current = GROUPS.find((g) => g.id === params.get('s'))
  const open = (id) => setParams(id ? { s: id } : {})

  return (
    <div className="mx-auto max-w-5xl p-4 pb-10">
      {/* มือถือ: เห็นรายการหมวดก่อน แตะแล้วเข้าไปทีละหมวด / จอใหญ่: รายการซ้าย เนื้อหาขวา */}
      <div className={current ? 'hidden md:block' : ''}>
        <PageHeader icon="⚙️" title="ตั้งค่า" desc="เลือกหัวข้อที่ต้องการปรับ การเปลี่ยนแปลงบันทึกอัตโนมัติ" />
      </div>
      <div className="md:grid md:grid-cols-[16rem_1fr] md:gap-6">
        <nav className={`${current ? 'hidden md:block' : ''} space-y-1`}>
          {GROUPS.map((g) => (
            <button
              key={g.id}
              onClick={() => open(g.id)}
              className={`flex w-full items-center gap-3 rounded-xl p-3 text-left transition ${
                (current || GROUPS[0]).id === g.id ? 'md:bg-emerald-50 md:text-emerald-800' : ''
              } bg-white hover:bg-slate-50 md:bg-transparent`}
            >
              <span className="text-2xl">{g.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{g.title}</span>
                <span className="block truncate text-xs text-slate-500">{g.desc}</span>
              </span>
              <span className="text-slate-300 md:hidden">›</span>
            </button>
          ))}
        </nav>
        <div className={current ? '' : 'hidden md:block'}>
          {current && (
            <button className="mb-3 text-sm text-emerald-700 md:hidden" onClick={() => open(null)}>
              ‹ ตั้งค่าทั้งหมด
            </button>
          )}
          <GroupBody id={(current || GROUPS[0]).id} />
        </div>
      </div>
    </div>
  )
}

function GroupBody({ id }) {
  const g = GROUPS.find((x) => x.id === id)
  const body = {
    shop: <ShopSettings />,
    sale: <SaleSettings />,
    pay: <PaySettings />,
    points: <PointSettings />,
    staff: <StaffSettings />,
    cloud: <CloudSettings />,
    line: <LineSettings />,
    backup: <BackupSettings />,
  }[id]
  return (
    <div className="space-y-4">
      <h2 className="flex items-center gap-2 text-lg font-bold">
        <span>{g.icon}</span> {g.title}
      </h2>
      {body}
    </div>
  )
}

/** ช่องข้อความที่บันทึกทันที */
function TextField({ k, label, hint, ...props }) {
  const [s, update] = useSettings()
  return (
    <div>
      <label className="label">{label}</label>
      <input className="input" value={s[k] ?? ''} onChange={(e) => update({ [k]: e.target.value })} {...props} />
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

/** สวิตช์เปิด/ปิด พร้อมคำอธิบาย และบันทึกประวัติ */
function Toggle({ k, label, hint, disabled }) {
  const [s, update] = useSettings()
  return (
    <label className={`flex items-start gap-3 rounded-lg p-2 ${disabled ? 'opacity-50' : 'cursor-pointer hover:bg-slate-50'}`}>
      <input
        type="checkbox"
        className="mt-1 h-5 w-5 accent-emerald-600"
        checked={!!s[k]}
        disabled={disabled}
        onChange={(e) => {
          update({ [k]: e.target.checked })
          logAudit('settings', `${e.target.checked ? 'เปิด' : 'ปิด'}: ${label}`)
        }}
      />
      <span>
        <span className="block font-medium">{label}</span>
        {hint && <span className="block text-sm text-slate-500">{hint}</span>}
      </span>
    </label>
  )
}

function ShopSettings() {
  const [s, update] = useSettings()
  return (
    <>
      <Section title="ข้อมูลบนใบเสร็จ">
        <TextField k="shopName" label="ชื่อร้าน" />
        <TextField k="shopAddress" label="ที่อยู่" />
        <div className="grid grid-cols-2 gap-3">
          <TextField k="shopPhone" label="เบอร์โทร" inputMode="tel" />
          <TextField k="taxId" label="เลขผู้เสียภาษี" inputMode="numeric" />
        </div>
        <TextField k="receiptFooter" label="ข้อความท้ายใบเสร็จ" />
      </Section>
      <Section title="เครื่องพิมพ์ใบเสร็จ" desc="ตั้งเฉพาะเครื่องนี้">
        <div className="grid grid-cols-2 gap-2">
          {[58, 80].map((w) => (
            <button key={w} className={s.paperWidth === w ? 'btn-primary' : 'btn-ghost'} onClick={() => update({ paperWidth: w })}>
              กระดาษ {w} mm
            </button>
          ))}
        </div>
      </Section>
    </>
  )
}

function SaleSettings() {
  const [s, update] = useSettings()
  return (
    <Section>
      <div>
        <label className="label">ภาษีมูลค่าเพิ่ม (VAT)</label>
        <div className="grid grid-cols-2 gap-2">
          {[
            [0, 'ไม่คิด VAT'],
            [7, 'VAT 7% (รวมในราคาแล้ว)'],
          ].map(([v, label]) => (
            <button
              key={v}
              className={s.vatRate === v ? 'btn-primary' : 'btn-ghost'}
              onClick={() => {
                update({ vatRate: v })
                logAudit('settings', `VAT → ${label}`)
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <Toggle k="shiftRequired" label="ต้องเปิดกะก่อนขาย" hint="กันลืมนับเงินทอนตั้งต้น · ทุกบิลจะผูกกับกะเพื่อนับเงินตอนปิดกะ" />
      <Toggle k="allowNegativeStock" label="ขายได้แม้สต็อกไม่พอ" hint="ใช้เมื่อยังไม่ได้บันทึกของเข้า สต็อกจะติดลบได้" />
      <p className="text-sm text-slate-500">
        ตั้งโปรโมชั่นได้ที่หน้า{' '}
        <Link className="text-emerald-700 underline" to="/promotions">
          🎁 โปรโมชั่น
        </Link>
      </p>
    </Section>
  )
}

function PaySettings() {
  const [s] = useSettings()
  const before = useRef(s.promptPayId)
  return (
    <Section desc="ลูกค้าสแกน QR แล้วยอดเงินขึ้นให้อัตโนมัติ">
      <TextField
        k="promptPayId"
        label="เบอร์มือถือ หรือเลขบัตรประชาชน / เลขผู้เสียภาษี"
        inputMode="numeric"
        placeholder="08xxxxxxxx"
        onBlur={() => {
          if (before.current !== s.promptPayId) logAudit('settings', `เปลี่ยนพร้อมเพย์เป็น ${s.promptPayId || '(ว่าง)'}`)
          before.current = s.promptPayId
        }}
      />
      {s.promptPayId && !isValidPromptPayId(s.promptPayId) && <p className="text-sm text-rose-600">ต้องเป็นตัวเลข 10, 13 หรือ 15 หลัก</p>}
      {isValidPromptPayId(s.promptPayId) && (
        <div className="text-center">
          <PromptPayQR id={s.promptPayId} amount={100} size={160} />
          <p className="text-xs text-slate-500">QR ทดสอบ ฿1.00 ลองสแกนด้วยแอปธนาคารเพื่อตรวจว่าชื่อบัญชีถูกต้อง (ไม่ต้องโอนจริง)</p>
        </div>
      )}
    </Section>
  )
}

function PointSettings() {
  const [s, update] = useSettings()
  const money = (k) => (
    <input
      className="input"
      inputMode="decimal"
      value={s[k] / 100}
      onChange={(e) => update({ [k]: Math.max(0, Math.round((parseFloat(e.target.value) || 0) * 100)) })}
      onBlur={() => logAudit('settings', `แต้ม: ${k === 'pointsEarnPer' ? 'ซื้อครบ' : '1 แต้ม ='} ฿${s[k] / 100}`)}
    />
  )
  return (
    <Section>
      <Toggle k="pointsEnabled" label="เปิดระบบแต้มสะสม" hint="ลูกค้าสมาชิกได้แต้มจากยอดซื้อ และใช้แต้มเป็นส่วนลดได้" />
      <div className={`grid grid-cols-2 gap-3 ${s.pointsEnabled ? '' : 'pointer-events-none opacity-50'}`}>
        <div>
          <label className="label">ซื้อครบทุก (บาท) ได้ 1 แต้ม</label>
          {money('pointsEarnPer')}
        </div>
        <div>
          <label className="label">1 แต้ม ใช้เป็นส่วนลดได้ (บาท)</label>
          {money('pointsRedeemValue')}
        </div>
      </div>
      <p className="text-xs text-slate-500">
        ตัวอย่าง: ซื้อ ฿100 ได้ {s.pointsEarnPer > 0 ? Math.floor(10000 / s.pointsEarnPer) : 0} แต้ม · สะสม 100 แต้ม ลดได้ ฿{s.pointsRedeemValue || 0} · คิดแต้มจากยอดสุทธิหลังหักส่วนลด
      </p>
    </Section>
  )
}

function LineSettings() {
  const cloud = useCloud()
  const [s] = useSettings()
  const [hasToken, setHasToken] = useState(null)
  const [token, setToken] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const isCloud = cloud.mode === 'cloud'

  useEffect(() => {
    if (isCloud) hasLineToken().then(setHasToken, () => setHasToken(false))
  }, [isCloud])

  const run = async (label, fn) => {
    setBusy(true)
    setMsg(label)
    try {
      setMsg(await fn())
    } catch (e) {
      setMsg(`❌ ${e.message}`)
    }
    setBusy(false)
  }

  if (!isCloud)
    return (
      <Section>
        <p className="text-sm text-slate-600">
          แจ้งเตือน LINE ต้องเปิด “ใช้หลายเครื่อง (ซิงก์คลาวด์)” ก่อน เพราะต้องส่งผ่านเซิร์ฟเวอร์ของร้าน
        </p>
        <Link to="/settings?s=cloud" className="btn-primary">
          ☁️ ไปตั้งค่าใช้หลายเครื่อง
        </Link>
      </Section>
    )

  return (
    <>
      <Section title="1. เชื่อม LINE Official Account" desc="ข้อความจะถูกส่งถึงทุกคนที่เพิ่ม LINE OA ของร้านเป็นเพื่อน (เช่น เจ้าของ ผู้จัดการ)">
        <details className="rounded-lg bg-slate-50 p-3 text-sm">
          <summary className="cursor-pointer font-medium">วิธีขอ Channel access token (ทำครั้งเดียว)</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-slate-600">
            <li>
              สร้าง LINE OA ฟรีที่{' '}
              <a className="text-emerald-700 underline" href="https://manager.line.biz" target="_blank" rel="noreferrer">
                manager.line.biz
              </a>
            </li>
            <li>ในหน้า OA: ตั้งค่า → Messaging API → กด “เปิดใช้ Messaging API”</li>
            <li>
              ไปที่{' '}
              <a className="text-emerald-700 underline" href="https://developers.line.biz/console/" target="_blank" rel="noreferrer">
                developers.line.biz
              </a>{' '}
              → เลือก Channel → แท็บ Messaging API → “Channel access token (long-lived)” → Issue → คัดลอก
            </li>
            <li>ใช้มือถือของเจ้าของ เพิ่ม LINE OA นี้เป็นเพื่อน</li>
          </ol>
        </details>
        <div className="flex gap-2">
          <input className="input" type="password" placeholder={hasToken ? '•••••••• (ใส่ใหม่เพื่อเปลี่ยน)' : 'วาง Channel access token'} value={token} onChange={(e) => setToken(e.target.value)} />
          <button
            className="btn-primary shrink-0"
            disabled={busy || token.trim().length < 20}
            onClick={() =>
              run('กำลังบันทึก…', async () => {
                await saveLineToken(token)
                setToken('')
                setHasToken(true)
                logAudit('settings', 'ตั้งค่า LINE token')
                return '✅ บันทึก token แล้ว ลองกด “ทดสอบส่ง”'
              })
            }
          >
            บันทึก
          </button>
        </div>
        <p className="text-xs text-slate-500">
          สถานะ: {hasToken == null ? 'กำลังตรวจ…' : hasToken ? '✅ ใส่ token แล้ว' : 'ยังไม่ได้ใส่ token'} · token เก็บไว้ที่เซิร์ฟเวอร์ ไม่แสดงในแอป
        </p>
      </Section>

      <Section title="2. เลือกเรื่องที่จะแจ้ง">
        <Toggle k="lineEnabled" label="เปิดแจ้งเตือน LINE" disabled={!hasToken} />
        <Toggle k="lineShiftClose" label="ส่งสรุปยอดเมื่อปิดกะ" hint="ยอดขาย เงินสด/โอน และเงินขาด–เกิน" disabled={!hasToken || !s.lineEnabled} />
        <Toggle k="lineLowStock" label="แจ้งเมื่อสินค้าใกล้หมด" hint="ส่งครั้งเดียวตอนสต็อกลดถึงจุดเตือนที่ตั้งไว้ในสินค้า" disabled={!hasToken || !s.lineEnabled} />
      </Section>

      <Section title="3. ทดสอบ">
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" disabled={busy || !hasToken} onClick={() => run('กำลังส่ง…', async () => (await sendLine(`✅ ทดสอบแจ้งเตือนจาก EasyPOS (${s.shopName})`), '✅ ส่งแล้ว ดูใน LINE ได้เลย'))}>
            ทดสอบส่ง
          </button>
          <button className="btn-ghost" disabled={busy || !hasToken} onClick={() => run('กำลังส่ง…', async () => (await sendLine(await todaySummaryText()), '✅ ส่งสรุปยอดวันนี้แล้ว'))}>
            📊 ส่งสรุปยอดวันนี้
          </button>
        </div>
        {msg && <p className="text-sm">{msg}</p>}
        <p className="text-xs text-slate-500">LINE OA แบบฟรีส่งได้ประมาณ 200–300 ข้อความ/เดือน (นับตามจำนวนเพื่อนที่ได้รับ)</p>
      </Section>
    </>
  )
}

function BackupSettings() {
  const [s] = useSettings()
  const cloud = useCloud()
  const [persisted, setPersisted] = useState(null)
  const [usage, setUsage] = useState(null)
  const [msg, setMsg] = useState('')
  const fileRef = useRef(null)

  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersisted)
    navigator.storage?.estimate?.().then(setUsage)
  }, [])

  const restore = async (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    const warn =
      cloud.mode === 'cloud'
        ? 'การกู้คืนจะแทนที่ข้อมูลทั้งหมดของร้าน (ทุกเครื่อง) ด้วยข้อมูลจากไฟล์ ดำเนินการต่อ?'
        : 'การกู้คืนจะแทนที่ข้อมูลทั้งหมดในเครื่องนี้ด้วยข้อมูลจากไฟล์ ดำเนินการต่อ?'
    if (!confirm(warn)) return
    try {
      await importBackup(file)
      await initIds(db, ALL_TABLES)
      logAudit('data', `กู้คืนข้อมูลจากไฟล์ ${file.name}`)
      setMsg('✅ กู้คืนข้อมูลเรียบร้อย')
    } catch (err) {
      setMsg(`❌ ${err.message}`)
    }
  }

  const daysSinceBackup = s.lastBackupAt ? Math.floor((Date.now() - s.lastBackupAt) / 86400000) : null

  return (
    <Section
      desc={
        cloud.mode === 'cloud'
          ? 'ข้อมูลร้านเก็บบนคลาวด์และในทุกเครื่องแล้ว แต่ควรสำรองเป็นไฟล์ไว้เป็นระยะ เผื่อมีการลบผิดพลาด'
          : 'ข้อมูลทั้งหมดอยู่ในเบราว์เซอร์ของเครื่องนี้เท่านั้น ถ้าล้างข้อมูลเบราว์เซอร์หรือเครื่องเสีย ข้อมูลจะหาย ควรสำรองเป็นไฟล์อย่างน้อยวันละครั้ง'
      }
    >
      <div className={`rounded-lg p-2 text-sm ${daysSinceBackup == null || daysSinceBackup >= 1 ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}>
        สำรองล่าสุด: {s.lastBackupAt ? `${dateTime(s.lastBackupAt)}` : 'ยังไม่เคยสำรอง'}
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" onClick={exportBackup}>
          ⬇️ ดาวน์โหลดไฟล์สำรอง
        </button>
        <button className="btn-ghost" onClick={() => fileRef.current.click()}>
          ⬆️ กู้คืนจากไฟล์
        </button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={restore} />
      </div>
      {msg && <p className="text-sm">{msg}</p>}
      <div className="text-xs text-slate-500">
        พื้นที่ที่ใช้: {usage ? `${(usage.usage / 1024 / 1024).toFixed(1)} MB` : '-'} · ป้องกันเบราว์เซอร์ลบข้อมูลอัตโนมัติ:{' '}
        {persisted ? (
          '✅ เปิดแล้ว'
        ) : (
          <button className="underline" onClick={async () => setPersisted(await requestPersistence())}>
            ❌ ยังไม่เปิด (กดเพื่อขอสิทธิ์)
          </button>
        )}
      </div>
    </Section>
  )
}
