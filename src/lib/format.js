const money = new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** สตางค์ -> "1,234.50" */
export const baht = (satang) => money.format((satang || 0) / 100)

/** ข้อความที่ผู้ใช้พิมพ์ (บาท) -> สตางค์ */
export const toSatang = (text) => {
  const n = parseFloat(String(text).replace(/,/g, ''))
  return Number.isFinite(n) ? Math.round(n * 100) : 0
}

/** สตางค์ -> ค่าใน input */
export const toBahtInput = (satang) => (satang ? String(satang / 100) : '')

export const dateTime = (ts) =>
  new Date(ts).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })

export const dateOnly = (ts) => new Date(ts).toLocaleDateString('th-TH', { dateStyle: 'medium' })

export const startOfDay = (d = new Date()) => {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x.getTime()
}

/** ค่าสำหรับ <input type="date"> ตามเวลาท้องถิ่น */
export const toDateInput = (ts) => {
  const d = new Date(ts)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export const fromDateInput = (s) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}

/** ตัวอักษรแรกสำหรับรูปวงกลม: ข้ามสระหน้า (เ แ โ ใ ไ) ไปใช้พยัญชนะ เช่น "เจ้าของ" -> "จ" */
export const initial = (name) => {
  const s = String(name || '').trim()
  return (s.replace(/^[เแโใไ]+/, '') || s).slice(0, 1) || '?'
}
