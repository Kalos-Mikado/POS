import { NavLink, Route, Routes } from 'react-router-dom'
import { useEffect, useState } from 'react'
import Sale from './pages/Sale'
import Products from './pages/Products'
import Orders from './pages/Orders'
import Reports from './pages/Reports'
import Settings from './pages/Settings'

const NAV = [
  { to: '/', label: 'ขาย', icon: '🛒' },
  { to: '/products', label: 'สินค้า', icon: '📦' },
  { to: '/orders', label: 'บิล', icon: '🧾' },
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

export default function App() {
  const online = useOnline()
  return (
    <div className="flex h-full flex-col md:flex-row">
      <nav className="order-last flex shrink-0 border-t border-slate-200 bg-white md:order-first md:w-24 md:flex-col md:border-t-0 md:border-r md:py-3">
        <div className="hidden px-2 pb-3 text-center text-sm font-bold text-emerald-700 md:block">EasyPOS</div>
        {NAV.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.to === '/'}
            className={({ isActive }) =>
              `flex flex-1 flex-col items-center gap-0.5 py-2 text-xs md:flex-none md:py-3 ${
                isActive ? 'text-emerald-700 font-semibold' : 'text-slate-500'
              }`
            }
          >
            <span className="text-xl">{n.icon}</span>
            {n.label}
          </NavLink>
        ))}
      </nav>
      <main className="relative min-h-0 flex-1 overflow-auto">
        {!online && (
          <div className="sticky top-0 z-10 bg-amber-100 px-4 py-1 text-center text-sm text-amber-800">
            ออฟไลน์อยู่ ใช้งานได้ตามปกติ ข้อมูลเก็บในเครื่องนี้
          </div>
        )}
        <Routes>
          <Route path="/" element={<Sale />} />
          <Route path="/products" element={<Products />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/settings" element={<Settings />} />
        </Routes>
      </main>
    </div>
  )
}
