import { useCallback, useSyncExternalStore } from 'react'

// ค่าตั้งค่าร้านเก็บใน Local Storage (เล็ก อ่านเร็ว ไม่ต้องรอ async)
const KEY = 'pos-settings'

export const DEFAULT_SETTINGS = {
  shopName: 'ร้านของฉัน',
  shopAddress: '',
  shopPhone: '',
  taxId: '',
  vatRate: 0, // 0 = ไม่คิด VAT, 7 = VAT 7% (รวมในราคาแล้ว)
  promptPayId: '', // เบอร์มือถือหรือเลขบัตรประชาชน
  paperWidth: 58, // 58 หรือ 80 mm
  receiptFooter: 'ขอบคุณที่อุดหนุนค่ะ/ครับ',
  allowNegativeStock: false,
  lastBackupAt: null,
}

let cache = read()
const listeners = new Set()

function read() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function getSettings() {
  return cache
}

export function setSettings(patch) {
  cache = { ...cache, ...patch }
  localStorage.setItem(KEY, JSON.stringify(cache))
  listeners.forEach((l) => l())
}

// ซิงก์เมื่อเปิดหลายแท็บ
window.addEventListener('storage', (e) => {
  if (e.key === KEY) {
    cache = read()
    listeners.forEach((l) => l())
  }
})

function subscribe(cb) {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function useSettings() {
  const settings = useSyncExternalStore(subscribe, getSettings)
  const update = useCallback((patch) => setSettings(patch), [])
  return [settings, update]
}
