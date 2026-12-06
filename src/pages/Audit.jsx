import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { dateTime, fromDateInput, toDateInput, startOfDay } from '../lib/format'
import { AUDIT_ACTIONS } from '../lib/audit'
import PageHeader, { Empty } from '../components/PageHeader'

const DAY = 86400000

export default function Audit() {
  const [day, setDay] = useState(toDateInput(startOfDay()))
  const [action, setAction] = useState('')
  const [who, setWho] = useState('')
  const from = fromDateInput(day)

  const rows = useLiveQuery(
    () =>
      db.auditLog
        .where('at')
        .between(from, from + DAY, true, false)
        .reverse()
        .toArray(),
    [from],
  )
  const people = [...new Set((rows || []).map((r) => r.staffName || 'ไม่ระบุ'))]
  const list = (rows || []).filter((r) => (!action || r.action === action) && (!who || (r.staffName || 'ไม่ระบุ') === who))

  return (
    <div className="mx-auto max-w-3xl p-4 pb-10">
      <PageHeader icon="🕵️" title="ประวัติการแก้ไข" desc="บันทึกอัตโนมัติว่าใครยกเลิกบิล ให้ส่วนลด แก้ราคา ปรับสต็อก หรือเปลี่ยนการตั้งค่า เมื่อไร" />
      <div className="mb-3 flex flex-wrap gap-2">
        <div className="flex items-center gap-1">
          <button className="btn-ghost px-3" onClick={() => setDay(toDateInput(from - DAY))} aria-label="วันก่อนหน้า">
            ‹
          </button>
          <input type="date" className="input w-auto" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
          <button className="btn-ghost px-3" onClick={() => setDay(toDateInput(from + DAY))} aria-label="วันถัดไป">
            ›
          </button>
        </div>
        <select className="input w-auto" value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">ทุกเรื่อง</option>
          {Object.entries(AUDIT_ACTIONS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select className="input w-auto" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">ทุกคน</option>
          {people.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </div>
      <div className="card divide-y divide-slate-100">
        {rows && list.length === 0 && <Empty icon="🗒️" title="ไม่มีรายการในวันนี้" hint="เลือกวันอื่น หรือเปลี่ยนตัวกรองด้านบน" />}
        {list.map((r) => (
          <div key={r.id} className="flex gap-3 p-3">
            <div className="w-12 shrink-0 text-xs text-slate-400">{dateTime(r.at).split(' ').pop()}</div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{AUDIT_ACTIONS[r.action] || r.action}</div>
              <div className="text-sm text-slate-600">{r.detail}</div>
              <div className="text-xs text-slate-400">
                {r.staffName || 'ไม่ระบุผู้ใช้'}
                {r.deviceName ? ` · ${r.deviceName}` : ''}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
