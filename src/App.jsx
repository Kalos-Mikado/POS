import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { useEffect, useState } from 'react'
import Sale from './pages/Sale'
import Products from './pages/Products'
import Orders from './pages/Orders'
import Reports from './pages/Reports'
import Settings from './pages/Settings'
import Customers from './pages/Customers'
import Purchases from './pages/Purchases'
import Shifts from './pages/Shifts'
import Promotions from './pages/Promotions'
import Audit from './pages/Audit'
import Menu from './pages/Menu'
import LockScreen from './components/LockScreen'
import LogoutButton from './components/LogoutButton'
import { useStaff } from './hooks/useStaff'
import { useSettings } from './hooks/useSettings'
import { seedIfEmpty } from './db/db'
import { ReLogin, Welcome } from './cloud/CloudForms'
import { SyncBadge, useCloud } from './cloud/CloudSettings'
import { leaveShop, useSyncStatus } from './cloud/sync'
import { GROUPS, PAGES } from './nav'

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}

/** แถบด้านซ้าย (แท็บเล็ต/คอม): จัดเป็นกลุ่ม มีชื่อเต็มเมื่อจอกว้าง */
function SideNav({ pages, cloud, staff, shopName }) {
  const groups = Object.keys(GROUPS)
    .map((g) => [g, pages.filter((p) => p.group === g)])
    .filter(([, list]) => list.length)
  return (
    <nav className="hidden shrink-0 flex-col overflow-y-auto border-r border-slate-200 bg-white py-3 md:flex md:w-20 lg:w-56">
      <div className="px-2 pb-3 text-center lg:px-4 lg:text-left">
        <div className="text-sm font-bold text-emerald-700 lg:text-lg">EasyPOS</div>
        <div className="hidden truncate text-xs text-slate-500 lg:block">{shopName}</div>
      </div>
      {groups.map(([g, list]) => (
        <div key={g} className="mb-2">
          <div className="hidden px-4 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400 lg:block">{GROUPS[g]}</div>
          {list.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === '/'}
              className={({ isActive }) =>
                `mx-2 flex flex-col items-center gap-0.5 rounded-lg px-2 py-2 text-xs lg:flex-row lg:gap-3 lg:text-sm ${
                  isActive ? 'bg-emerald-50 font-semibold text-emerald-700' : 'text-slate-600 hover:bg-slate-50'
                }`
              }
            >
              <span className="text-xl lg:text-lg">{n.icon}</span>
              <span className="lg:hidden">{n.short || n.label}</span>
              <span className="hidden lg:inline">{n.label}</span>
            </NavLink>
          ))}
        </div>
      ))}
      <div className="mt-auto space-y-1 px-2 pt-2">
        {cloud.mode === 'cloud' && (
          <div className="flex flex-col items-center gap-0.5 rounded-lg px-2 py-2 text-xs text-slate-500 lg:flex-row lg:gap-3 lg:text-sm" title="สถานะซิงก์คลาวด์">
            <SyncBadge />
            <span className="max-w-full truncate">{cloud.shopCode}</span>
          </div>
        )}
        {staff.enabled && <LogoutButton variant="side" />}
      </div>
    </nav>
  )
}

/** แถบล่าง (มือถือ): 4 หน้าที่ใช้บ่อย + "เมนู" รวมทุกอย่าง */
function BottomNav({ pages }) {
  const main = pages.filter((p) => p.main)
  const cls = ({ isActive }) => `flex flex-1 flex-col items-center gap-0.5 py-2 text-xs ${isActive ? 'font-semibold text-emerald-700' : 'text-slate-500'}`
  return (
    <nav className="flex shrink-0 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
      {main.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.to === '/'} className={cls}>
          <span className="text-xl">{n.icon}</span>
          {n.short || n.label}
        </NavLink>
      ))}
      <NavLink to="/menu" className={cls}>
        <span className="text-xl">☰</span>
        เมนู
      </NavLink>
    </nav>
  )
}

export default function App() {
  const online = useOnline()
  const staff = useStaff()
  const [settings] = useSettings()
  const { pathname } = useLocation()
  const cloud = useCloud()
  const sync = useSyncStatus()

  if (!cloud.mode) return <Welcome onLocal={() => seedIfEmpty()} />
  if (cloud.mode === 'cloud' && sync.state === 'auth')
    return (
      <ReLogin
        onLeave={() => confirm('ออกจากร้านและลบข้อมูลร้านออกจากเครื่องนี้? (ข้อมูลบนคลาวด์ยังอยู่)') && leaveShop({ keepData: false })}
      />
    )
  if (staff.enabled && staff.loading) return null
  if (staff.enabled && !staff.current) return <LockScreen />

  const pages = PAGES.filter((n) => staff.canVisit(n.to))

  return (
    <div className="flex h-full flex-col md:flex-row">
      <SideNav pages={pages} cloud={cloud} staff={staff} shopName={settings.shopName} />
      <main className="relative order-first min-h-0 flex-1 overflow-auto md:order-none">
        {!online && (
          <div className="sticky top-0 z-10 bg-amber-100 px-4 py-1 text-center text-sm text-amber-800">
            {cloud.mode === 'cloud'
              ? 'ออฟไลน์อยู่ ขายได้ตามปกติ ข้อมูลจะส่งขึ้นคลาวด์เมื่อกลับมาออนไลน์'
              : 'ออฟไลน์อยู่ ใช้งานได้ตามปกติ ข้อมูลเก็บในเครื่องนี้'}
          </div>
        )}
        {!staff.canVisit(pathname) ? (
          <Navigate to="/" replace />
        ) : (
          <Routes>
            <Route path="/" element={<Sale />} />
            <Route path="/products" element={<Products />} />
            <Route path="/purchases" element={<Purchases />} />
            <Route path="/promotions" element={<Promotions />} />
            <Route path="/orders" element={<Orders />} />
            <Route path="/shifts" element={<Shifts />} />
            <Route path="/customers" element={<Customers />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/audit" element={<Audit />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/menu" element={<Menu pages={pages} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        )}
      </main>
      <BottomNav pages={pages} />
    </div>
  )
}
