import { Link } from 'react-router-dom'
import { GROUPS } from '../nav'
import { useSettings } from '../hooks/useSettings'
import LogoutButton from '../components/LogoutButton'
import { useCloud, SyncBadge } from '../cloud/CloudSettings'
import { useCurrentShift } from '../lib/shifts'
import { baht } from '../lib/format'

/** หน้ารวมเมนูทั้งหมด (มือถือ): ทุกหน้ามีคำอธิบายสั้นๆ ว่าใช้ทำอะไร */
export default function Menu({ pages }) {
  const [s] = useSettings()
  const cloud = useCloud()
  const shift = useCurrentShift()

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 pb-8">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-bold">{s.shopName}</h1>
          <p className="text-sm text-slate-500">
            {cloud.mode === 'cloud' ? (
              <span className="inline-flex items-center gap-1">
                <SyncBadge /> ร้าน {cloud.shopCode} · {cloud.deviceName}
              </span>
            ) : (
              'ใช้งานเครื่องเดียว'
            )}
          </p>
        </div>
      </div>

      <LogoutButton variant="card" />

      {shift !== undefined && (
        <Link to="/shifts" className={`card flex items-center gap-3 p-3 ${shift ? 'border-emerald-300 bg-emerald-50' : ''}`}>
          <span className="text-2xl">💰</span>
          <span className="flex-1 text-sm">
            {shift ? (
              <>
                <b>กะเปิดอยู่</b> · เงินตั้งต้น ฿{baht(shift.openingCash)}
              </>
            ) : (
              <>
                <b>ยังไม่เปิดกะ</b> · แตะเพื่อเปิดกะและนับเงินลิ้นชัก
              </>
            )}
          </span>
          <span className="text-slate-400">›</span>
        </Link>
      )}

      {Object.entries(GROUPS).map(([g, label]) => {
        const list = pages.filter((p) => p.group === g)
        if (!list.length) return null
        return (
          <div key={g}>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</h2>
            <div className="grid grid-cols-2 gap-2">
              {list.map((p) => (
                <Link key={p.to} to={p.to} className="card flex flex-col gap-1 p-3 transition hover:border-emerald-400 active:scale-[.98]">
                  <span className="text-2xl">{p.icon}</span>
                  <span className="font-semibold">{p.label}</span>
                  <span className="text-xs leading-snug text-slate-500">{p.desc}</span>
                </Link>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
