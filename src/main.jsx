import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import App from './App'
import { ALL_TABLES, db, seedIfEmpty } from './db/db'
import { requestPersistence } from './lib/backup'
import { initIds } from './cloud/ids'
import { getCloud, setCloud } from './cloud/state'
import { cloudAvailable } from './cloud/supabase'
import { startSync } from './cloud/sync'
import { startLineAlerts } from './lib/line'

async function boot() {
  await db.open()
  if (!getCloud().mode) {
    // เครื่องที่ใช้งานอยู่แล้วก่อนมีระบบคลาวด์ → ใช้แบบเครื่องเดียวต่อไป (เปิดคลาวด์ได้ในหน้าตั้งค่า)
    const hasData = (await db.products.count()) + (await db.orders.count()) > 0
    if (hasData || !cloudAvailable) setCloud({ mode: 'local' })
  }
  await initIds(db, ALL_TABLES)
  if (getCloud().mode === 'local') await seedIfEmpty()
  if (getCloud().mode === 'cloud') startSync()
  startLineAlerts()
}

requestPersistence()
boot()
  .catch((err) => console.error('boot', err))
  .finally(() =>
    createRoot(document.getElementById('root')).render(
      <StrictMode>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </StrictMode>,
    ),
  )
