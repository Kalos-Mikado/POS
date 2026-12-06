import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { useEffect, useState } from 'react'
import Sale from './pages/Sale'
import Products from './pages/Products'
import Orders from './pages/Orders'
import Reports from './pages/Reports'
import Settings from './pages/Settings'
import Customers from './pages/Customers'
import Purchases from './pages/Purchases'
import LockScreen from './components/LockScreen'
import Modal from './components/Modal'
import { setCurrentStaff, useStaff } from './hooks/useStaff'
import { seedIfEmpty } from './db/db'
import { ReLogin, Welcome } from './cloud/CloudForms'
import { SyncBadge, useCloud } from './cloud/CloudSettings'
import { leaveShop, useSyncStatus } from './cloud/sync'

const NAV = [
  { to: '/', label: 'ขาย', icon: '🛒' },
  { to: '/products', label: 'สินค้า', icon: '📦' },
  // จอมือถือมีที่จำกัด: เข้าหน้าซื้อเข้าจากปุ่มในหน้าสินค้าแทน
  { to: '/purchases', label: 'ซื้อเข้า', icon: '📥', desktopOnly: true },
  { to: '/orders', label: 'บิล', icon: '🧾' },
  { to: '/customers', label: 'ลูกค้า', icon: '👥' },
  { to: '/reports', label: 'สรุป', icon: '📊' },
  { to: '/settings', label: 'ตั้งค่า', icon: '⚙️' },
]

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

const itemClass = (isActive) =>
  `flex flex-1 flex-col items-center gap-0.5 py-2 text-xs md:flex-none md:py-3 ${
    isActive ? 'text-emerald-700 font-semibold' : 'text-slate-500'
  }`

export default function App() {
  const online = useOnline()
  const staff = useStaff()
  const { pathname } = useLocation()
  const [confirmLogout, setConfirmLogout] = useState(false)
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

  const nav = NAV.filter((n) => staff.canVisit(n.to))

  return (
    <div className="flex h-full flex-col md:flex-row">
      <nav className="order-last flex shrink-0 border-t border-slate-200 bg-white md:order-first md:w-24 md:flex-col md:border-t-0 md:border-r md:py-3">
        <div className="hidden px-2 pb-3 text-center text-sm font-bold text-emerald-700 md:block">EasyPOS</div>
        {nav.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.to === '/'}
            className={({ isActive }) => `${itemClass(isActive)} ${n.desktopOnly ? 'hidden md:flex' : ''}`}
          >
            <span className="text-xl">{n.icon}</span>
            {n.label}
          </NavLink>
        ))}
        {cloud.mode === 'cloud' && (
          <div className={`${itemClass(false)} ${staff.enabled ? '' : 'md:mt-auto'} hidden md:flex`} title="สถานะซิงก์คลาวด์">
            <SyncBadge />
            <span className="max-w-16 truncate">{cloud.shopCode}</span>
          </div>
        )}
        {staff.enabled && (
          <button className={`${itemClass(false)} ${cloud.mode === 'cloud' ? '' : 'md:mt-auto'}`} onClick={() => setConfirmLogout(true)} title="ออกจากระบบ / เปลี่ยนผู้ใช้">
            <span className="text-xl">🔒</span>
            <span className="max-w-16 truncate">{staff.current.name}</span>
          </button>
        )}
      </nav>
      {confirmLogout && (
        <Modal title="ออกจากระบบ?" onClose={() => setConfirmLogout(false)}>
          <p className="mb-1">
            ต้องการออกจากระบบของ <b>{staff.current.name}</b> ใช่ไหม?
          </p>
          <p className="mb-4 text-sm text-slate-500">ต้องใส่ PIN อีกครั้งเพื่อเข้าใช้งาน · สินค้าในตะกร้าที่ยังไม่ชำระจะหายไป ถ้าจะเก็บไว้ให้กด "พักบิล" ก่อน</p>
          <div className="flex gap-2">
            <button className="btn-ghost flex-1" onClick={() => setConfirmLogout(false)} autoFocus>
              ยกเลิก
            </button>
            <button
              className="btn-danger flex-1"
              onClick={() => {
                setConfirmLogout(false)
                setCurrentStaff(null)
              }}
            >
              🔒 ออกจากระบบ
            </button>
          </div>
        </Modal>
      )}
      <main className="relative min-h-0 flex-1 overflow-auto">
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
            <Route path="/orders" element={<Orders />} />
            <Route path="/customers" element={<Customers />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        )}
      </main>
    </div>
  )
}
