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
  staffEnabled: false, // เปิดระบบพนักงาน + PIN
  pointsEnabled: false, // เปิดระบบแต้มสะสม
  pointsEarnPer: 2500, // ซื้อครบทุกกี่สตางค์ ได้ 1 แต้ม (2500 = 25 บาท)
  pointsRedeemValue: 100, // 1 แต้ม มีค่ากี่สตางค์ (100 = 1 บาท)
  shiftRequired: false, // ต้องเปิดกะก่อนขาย
  lineEnabled: false, // แจ้งเตือนผ่าน LINE OA
  lineLowStock: true, // แจ้งเมื่อสินค้าใกล้หมด
  lineShiftClose: true, // ส่งสรุปเมื่อปิดกะ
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

// ค่าที่เป็นของเครื่องนี้เท่านั้น (ไม่ซิงก์ไปเครื่องอื่น)
export const DEVICE_ONLY_SETTINGS = ['paperWidth', 'lastBackupAt']

const writeListeners = new Set()
/** แจ้งเมื่อค่าตั้งค่าถูกแก้ในเครื่องนี้ (ตัวซิงก์ใช้ส่งขึ้นคลาวด์) */
export const onSettingsWrite = (cb) => (writeListeners.add(cb), () => writeListeners.delete(cb))

/** opts.remote = ค่ามาจากคลาวด์ ไม่ต้องส่งกลับ */
export function setSettings(patch, opts = {}) {
  cache = { ...cache, ...patch }
  localStorage.setItem(KEY, JSON.stringify(cache))
  listeners.forEach((l) => l())
  if (!opts.remote) writeListeners.forEach((l) => l(patch))
}

/** ค่าตั้งค่าที่ใช้ร่วมกันทั้งร้าน */
export function sharedSettings() {
  const out = { ...cache }
  for (const k of DEVICE_ONLY_SETTINGS) delete out[k]
  return out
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
