import { useEffect, useRef, useState } from 'react'
import { useSettings } from '../hooks/useSettings'
import { exportBackup, importBackup, requestPersistence } from '../lib/backup'
import { isValidPromptPayId } from '../lib/promptpay'
import { dateTime } from '../lib/format'
import PromptPayQR from '../components/PromptPayQR'
import StaffSettings from '../components/StaffSettings'
import CloudSettings, { useCloud } from '../cloud/CloudSettings'
import { initIds } from '../cloud/ids'
import { ALL_TABLES, db } from '../db/db'

export default function Settings() {
  const [s, update] = useSettings()
  const [persisted, setPersisted] = useState(null)
  const [usage, setUsage] = useState(null)
  const [msg, setMsg] = useState('')
  const fileRef = useRef(null)
  const cloud = useCloud()

  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersisted)
    navigator.storage?.estimate?.().then(setUsage)
  }, [])

  const text = (key, label, props = {}) => (
    <div>
      <label className="label">{label}</label>
      <input className="input" value={s[key] ?? ''} onChange={(e) => update({ [key]: e.target.value })} {...props} />
    </div>
  )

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
      setMsg('✅ กู้คืนข้อมูลเรียบร้อย')
    } catch (err) {
      setMsg(`❌ ${err.message}`)
    }
  }

  const daysSinceBackup = s.lastBackupAt ? Math.floor((Date.now() - s.lastBackupAt) / 86400000) : null

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 pb-10">
      <h1 className="text-xl font-semibold">ตั้งค่า</h1>

      <section className="card space-y-3 p-4">
        <h2 className="font-semibold">ข้อมูลร้าน (แสดงบนใบเสร็จ)</h2>
        {text('shopName', 'ชื่อร้าน')}
        {text('shopAddress', 'ที่อยู่')}
        <div className="grid grid-cols-2 gap-3">
          {text('shopPhone', 'เบอร์โทร', { inputMode: 'tel' })}
          {text('taxId', 'เลขผู้เสียภาษี', { inputMode: 'numeric' })}
        </div>
        {text('receiptFooter', 'ข้อความท้ายใบเสร็จ')}
      </section>

      <section className="card space-y-3 p-4">
        <h2 className="font-semibold">การขาย</h2>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">VAT</label>
            <select className="input" value={s.vatRate} onChange={(e) => update({ vatRate: Number(e.target.value) })}>
              <option value={0}>ไม่คิด VAT</option>
              <option value={7}>7% (รวมในราคาแล้ว)</option>
            </select>
          </div>
          <div>
            <label className="label">ขนาดกระดาษใบเสร็จ</label>
            <select className="input" value={s.paperWidth} onChange={(e) => update({ paperWidth: Number(e.target.value) })}>
              <option value={58}>58 mm</option>
              <option value={80}>80 mm</option>
            </select>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={s.allowNegativeStock} onChange={(e) => update({ allowNegativeStock: e.target.checked })} />
          ขายได้แม้สต็อกไม่พอ (สต็อกติดลบได้)
        </label>
      </section>

      <section className="card space-y-3 p-4">
        <h2 className="font-semibold">พร้อมเพย์</h2>
        {text('promptPayId', 'เบอร์มือถือ หรือเลขบัตรประชาชน / เลขผู้เสียภาษี', { inputMode: 'numeric', placeholder: '08xxxxxxxx' })}
        {s.promptPayId && !isValidPromptPayId(s.promptPayId) && <p className="text-sm text-rose-600">ต้องเป็นตัวเลข 10, 13 หรือ 15 หลัก</p>}
        {isValidPromptPayId(s.promptPayId) && (
          <div className="text-center">
            <PromptPayQR id={s.promptPayId} amount={100} size={160} />
            <p className="text-xs text-slate-500">QR ทดสอบ ฿1.00 ลองสแกนด้วยแอปธนาคารเพื่อตรวจว่าชื่อบัญชีถูกต้อง (ไม่ต้องโอนจริง)</p>
          </div>
        )}
      </section>

      <section className="card space-y-3 p-4">
        <div className="flex items-center gap-2">
          <h2 className="mr-auto font-semibold">แต้มสะสมสมาชิก</h2>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={s.pointsEnabled} onChange={(e) => update({ pointsEnabled: e.target.checked })} />
            เปิดใช้งาน
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">ซื้อครบทุก (บาท) ได้ 1 แต้ม</label>
            <input
              className="input"
              inputMode="decimal"
              value={s.pointsEarnPer / 100}
              onChange={(e) => update({ pointsEarnPer: Math.max(0, Math.round((parseFloat(e.target.value) || 0) * 100)) })}
            />
          </div>
          <div>
            <label className="label">1 แต้ม ใช้เป็นส่วนลดได้ (บาท)</label>
            <input
              className="input"
              inputMode="decimal"
              value={s.pointsRedeemValue / 100}
              onChange={(e) => update({ pointsRedeemValue: Math.max(0, Math.round((parseFloat(e.target.value) || 0) * 100)) })}
            />
          </div>
        </div>
        <p className="text-xs text-slate-500">
          ตัวอย่าง: ซื้อ ฿100 ได้ {s.pointsEarnPer > 0 ? Math.floor(10000 / s.pointsEarnPer) : 0} แต้ม · สะสม 100 แต้ม ลดได้ ฿
          {(s.pointsRedeemValue || 0)} · คิดแต้มจากยอดสุทธิหลังหักส่วนลด
        </p>
      </section>

      <CloudSettings />

      <StaffSettings />

      <section className="card space-y-3 p-4">
        <h2 className="font-semibold">สำรองและกู้คืนข้อมูล</h2>
        <p className="text-sm text-slate-600">
          {cloud.mode === 'cloud'
            ? 'ข้อมูลร้านเก็บบนคลาวด์และในทุกเครื่องแล้ว แต่ควรสำรองเป็นไฟล์ไว้เป็นระยะ เผื่อมีการลบผิดพลาด'
            : 'ข้อมูลทั้งหมดอยู่ในเบราว์เซอร์ของเครื่องนี้เท่านั้น ถ้าล้างข้อมูลเบราว์เซอร์หรือเครื่องเสีย ข้อมูลจะหาย ควรสำรองเป็นไฟล์อย่างน้อยวันละครั้ง'}
        </p>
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
      </section>
    </div>
  )
}
