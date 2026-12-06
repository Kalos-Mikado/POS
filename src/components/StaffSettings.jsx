import { useState } from 'react'
import { initial } from '../lib/format'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { useSettings } from '../hooks/useSettings'
import {
  hashSecret, makeRecoveryCode, normalizeRecovery, pinFields, randomSalt, ROLES, setCurrentStaff, useStaff,
} from '../hooks/useStaff'
import Modal from './Modal'
import { logAudit } from '../lib/audit'

const validPin = (p) => /^\d{4,6}$/.test(p)

export default function StaffSettings() {
  const [s, update] = useSettings()
  const { current } = useStaff()
  const staff = useLiveQuery(() => db.staff.orderBy('name').toArray(), [])
  const [edit, setEdit] = useState(null)
  const [recovery, setRecovery] = useState(null)

  const activeOwners = (staff || []).filter((x) => x.role === 'owner' && x.active !== 0)

  const enable = async () => {
    if (!activeOwners.length) return alert('ต้องเพิ่ม "เจ้าของ" อย่างน้อย 1 คนก่อน')
    // รหัสกู้คืน: ใช้ปิดระบบ PIN ได้ถ้าลืม PIN เจ้าของ (แสดงครั้งเดียว)
    const code = makeRecoveryCode()
    const recoverySalt = randomSalt()
    const recoveryHash = await hashSecret(normalizeRecovery(code), recoverySalt)
    setCurrentStaff(activeOwners[0].id)
    update({ staffEnabled: true, recoverySalt, recoveryHash })
    logAudit('staff', 'เปิดระบบพนักงาน + PIN')
    setRecovery(code)
  }

  return (
    <section className="card space-y-3 p-4">
      <div className="flex items-center gap-2">
        <h2 className="mr-auto font-semibold">พนักงาน + PIN</h2>
        {s.staffEnabled ? (
          <button
            className="btn-ghost px-3 py-1 text-sm"
            onClick={() => confirm('ปิดระบบพนักงาน? ทุกคนจะเข้าได้ทุกหน้าโดยไม่ต้องใส่ PIN') && (update({ staffEnabled: false }), logAudit('staff', 'ปิดระบบพนักงาน + PIN'))}
          >
            ปิดระบบ
          </button>
        ) : (
          <button className="btn-primary px-3 py-1 text-sm" onClick={enable} disabled={!activeOwners.length}>
            เปิดระบบ
          </button>
        )}
      </div>
      <p className="text-sm text-slate-600">
        {s.staffEnabled
          ? `เปิดอยู่ · เข้าใช้งานในชื่อ ${current?.name ?? '-'}`
          : 'ปิดอยู่ · เพิ่ม "เจ้าของ" อย่างน้อย 1 คน แล้วกดเปิดระบบ'}
        <br />
        <span className="text-xs text-slate-500">
          เจ้าของเข้าได้ทุกหน้า · พนักงานขายเข้าได้เฉพาะ ขาย / บิล / ลูกค้า และยกเลิกบิลไม่ได้
        </span>
      </p>

      <ul className="divide-y divide-slate-100">
        {staff?.map((x) => (
          <li key={x.id} className={`flex items-center gap-3 py-2 ${x.active === 0 ? 'opacity-50' : ''}`}>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 font-bold text-emerald-700">{initial(x.name)}</span>
            <span className="flex-1">
              {x.name} {x.id === current?.id && <span className="text-xs text-emerald-700">(คุณ)</span>}
              <span className="block text-xs text-slate-500">
                {ROLES[x.role]}
                {x.active === 0 && ' · ปิดใช้งาน'}
              </span>
            </span>
            <button className="btn-ghost px-3 py-1 text-sm" onClick={() => setEdit(x)}>
              แก้ไข
            </button>
          </li>
        ))}
      </ul>
      <button className="btn-ghost w-full" onClick={() => setEdit({ name: '', role: staff?.length ? 'cashier' : 'owner', active: 1 })}>
        + เพิ่มผู้ใช้
      </button>

      {edit && <StaffForm staff={edit} all={staff || []} onClose={() => setEdit(null)} />}
      {recovery && (
        <Modal title="รหัสกู้คืน (เก็บไว้ให้ดี)">
          <p className="mb-3 text-sm text-slate-600">
            ถ้าลืม PIN ของเจ้าของ ใช้รหัสนี้ที่หน้าใส่ PIN เพื่อปิดระบบชั่วคราวแล้วตั้ง PIN ใหม่ <b>รหัสนี้จะแสดงครั้งเดียว</b> จดหรือถ่ายรูปเก็บไว้
          </p>
          <div className="mb-4 rounded-xl bg-slate-100 p-4 text-center font-mono text-3xl font-bold tracking-widest">{recovery}</div>
          <button className="btn-primary w-full" onClick={() => setRecovery(null)}>
            จดไว้แล้ว
          </button>
        </Modal>
      )}
    </section>
  )
}

function StaffForm({ staff, all, onClose }) {
  const [s] = useSettings()
  const isNew = !staff.id
  const [name, setName] = useState(staff.name)
  const [role, setRole] = useState(staff.role)
  const [active, setActive] = useState(staff.active !== 0)
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [error, setError] = useState('')

  // ห้ามทำให้ไม่เหลือเจ้าของที่ใช้งานได้ (จะเข้าหน้าตั้งค่าไม่ได้อีก)
  const otherOwners = all.filter((x) => x.id !== staff.id && x.role === 'owner' && x.active !== 0).length
  const wasActiveOwner = !isNew && staff.role === 'owner' && staff.active !== 0
  const losesOwner = wasActiveOwner && (role !== 'owner' || !active) && otherOwners === 0

  const save = async (e) => {
    e.preventDefault()
    if (!name.trim()) return setError('กรุณาใส่ชื่อ')
    if (losesOwner) return setError('ต้องมีเจ้าของที่ใช้งานได้อย่างน้อย 1 คน')
    if (isNew || pin) {
      if (!validPin(pin)) return setError('PIN ต้องเป็นตัวเลข 4–6 หลัก')
      if (pin !== pin2) return setError('PIN ทั้งสองช่องไม่ตรงกัน')
    }
    const data = { name: name.trim(), role, active: active ? 1 : 0, ...(pin ? await pinFields(pin) : {}) }
    if (isNew) await db.staff.add({ ...data, createdAt: Date.now() })
    else await db.staff.update(staff.id, data)
    logAudit('staff', isNew ? `เพิ่มผู้ใช้ "${data.name}"` : `แก้ไขผู้ใช้ "${data.name}"${pin ? ' (เปลี่ยน PIN)' : ''}${active ? '' : ' (ปิดใช้งาน)'}`)
    onClose()
  }

  const remove = async () => {
    if (wasActiveOwner && otherOwners === 0) return setError('ลบเจ้าของคนสุดท้ายไม่ได้')
    if (confirm(`ลบ "${staff.name}"? (บิลเก่ายังแสดงชื่อเดิม)`)) {
      await db.staff.delete(staff.id)
      logAudit('staff', `ลบผู้ใช้ "${staff.name}"`)
      onClose()
    }
  }

  return (
    <Modal title={isNew ? 'เพิ่มผู้ใช้' : 'แก้ไขผู้ใช้'} onClose={onClose}>
      <form className="space-y-3" onSubmit={save}>
        <div>
          <span className="label">ชื่อ</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        <div>
          <span className="label">ตำแหน่ง</span>
          <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
            {Object.entries(ROLES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <span className="label">{isNew ? 'PIN (4–6 หลัก)' : 'PIN ใหม่ (เว้นว่าง = ไม่เปลี่ยน)'}</span>
            <input className="input" type="password" inputMode="numeric" autoComplete="new-password" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} maxLength={6} />
          </div>
          <div>
            <span className="label">ยืนยัน PIN</span>
            <input className="input" type="password" inputMode="numeric" autoComplete="new-password" value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} maxLength={6} />
          </div>
        </div>
        {!isNew && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            เปิดใช้งาน
          </label>
        )}
        {s.staffEnabled && losesOwner && <p className="text-sm text-amber-700">ต้องมีเจ้าของที่ใช้งานได้อย่างน้อย 1 คน</p>}
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <div className="flex gap-2">
          {!isNew && (
            <button type="button" className="btn-ghost text-rose-600" onClick={remove}>
              ลบ
            </button>
          )}
          <button className="btn-primary ml-auto">บันทึก</button>
        </div>
      </form>
    </Modal>
  )
}
