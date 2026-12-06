import { useState } from 'react'
import Modal from './Modal'
import { setCurrentStaff, useStaff, ROLES } from '../hooks/useStaff'
import { initial } from '../lib/format'

/** ปุ่มผู้ใช้ปัจจุบัน + ยืนยันก่อนออกจากระบบ */
export default function LogoutButton({ variant = 'side' }) {
  const staff = useStaff()
  const [open, setOpen] = useState(false)
  if (!staff.enabled || !staff.current) return null
  const name = staff.current.name

  return (
    <>
      {variant === 'side' ? (
        <button
          className="flex w-full flex-col items-center gap-0.5 rounded-lg px-2 py-2 text-xs text-slate-600 hover:bg-slate-50 lg:flex-row lg:gap-3 lg:text-sm"
          onClick={() => setOpen(true)}
          title="ออกจากระบบ / เปลี่ยนผู้ใช้"
        >
          <span className="text-xl lg:text-lg">🔒</span>
          <span className="max-w-full truncate">{name}</span>
        </button>
      ) : (
        <div className="card flex items-center gap-3 p-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-100 text-lg font-bold text-emerald-700">{initial(name)}</div>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{name}</div>
            <div className="text-xs text-slate-500">{ROLES[staff.current.role]}</div>
          </div>
          <button className="btn-ghost" onClick={() => setOpen(true)}>
            🔒 ออกจากระบบ
          </button>
        </div>
      )}
      {open && (
        <Modal title="ออกจากระบบ?" onClose={() => setOpen(false)}>
          <p className="mb-1">
            ต้องการออกจากระบบของ <b>{name}</b> ใช่ไหม?
          </p>
          <p className="mb-4 text-sm text-slate-500">ต้องใส่ PIN อีกครั้งเพื่อเข้าใช้งาน · สินค้าในตะกร้าที่ยังไม่ชำระจะหายไป ถ้าจะเก็บไว้ให้กด "พักบิล" ก่อน</p>
          <div className="flex gap-2">
            <button className="btn-ghost flex-1" onClick={() => setOpen(false)} autoFocus>
              ยกเลิก
            </button>
            <button
              className="btn-danger flex-1"
              onClick={() => {
                setOpen(false)
                setCurrentStaff(null)
              }}
            >
              🔒 ออกจากระบบ
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
