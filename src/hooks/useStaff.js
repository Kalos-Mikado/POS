import { useSyncExternalStore } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { useSettings } from './useSettings'

/*
 * ระบบพนักงาน + PIN
 * - PIN เก็บเป็นค่า hash (SHA-256 + salt) ไม่เก็บตัวเลขจริง
 * - ผู้ที่ล็อกอินอยู่เก็บใน sessionStorage: ปิดแอปแล้วเปิดใหม่ต้องใส่ PIN อีกครั้ง
 * หมายเหตุ: เป็นการล็อกหน้าจอเพื่อแยกสิทธิ์ภายในร้าน ข้อมูลยังอยู่ในเบราว์เซอร์เครื่องนี้
 */

export const ROLES = { owner: 'เจ้าของ', cashier: 'พนักงานขาย' }

// หน้าที่พนักงานขายเข้าได้ (เจ้าของเข้าได้ทุกหน้า)
const CASHIER_PATHS = ['/', '/orders', '/customers', '/shifts', '/menu']

const KEY = 'pos-current-staff'
const listeners = new Set()
let currentId = Number(sessionStorage.getItem(KEY)) || null

export function setCurrentStaff(id) {
  currentId = id || null
  if (currentId) sessionStorage.setItem(KEY, String(currentId))
  else sessionStorage.removeItem(KEY)
  listeners.forEach((l) => l())
}

export const getCurrentStaffId = () => currentId

const subscribe = (cb) => (listeners.add(cb), () => listeners.delete(cb))

const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')

export function randomSalt() {
  return toHex(crypto.getRandomValues(new Uint8Array(16)))
}

export async function hashSecret(secret, salt) {
  const data = new TextEncoder().encode(`${salt}:${secret}`)
  return toHex(await crypto.subtle.digest('SHA-256', data))
}

export async function verifyPin(staff, pin) {
  return !!staff?.pinHash && (await hashSecret(pin, staff.pinSalt)) === staff.pinHash
}

export async function pinFields(pin) {
  const pinSalt = randomSalt()
  return { pinSalt, pinHash: await hashSecret(pin, pinSalt) }
}

/** รหัสกู้คืน 8 ตัว (ไม่มีตัวที่สับสนง่าย เช่น 0/O, 1/I) */
export function makeRecoveryCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const r = crypto.getRandomValues(new Uint8Array(8))
  const s = [...r].map((x) => chars[x % chars.length]).join('')
  return `${s.slice(0, 4)}-${s.slice(4)}`
}

export const normalizeRecovery = (code) => code.toUpperCase().replace(/[^A-Z0-9]/g, '')

export function useStaff() {
  const [settings] = useSettings()
  const id = useSyncExternalStore(subscribe, () => currentId)
  const current = useLiveQuery(() => (id ? db.staff.get(id) : null), [id])
  const enabled = !!settings.staffEnabled

  // ระบบปิดอยู่ = ทุกคนมีสิทธิ์เต็ม (แบบเดิม)
  if (!enabled) return { enabled, loading: false, current: null, isOwner: true, canVisit: () => true }

  const loading = current === undefined
  const valid = current && current.active !== 0 ? current : null
  const isOwner = valid?.role === 'owner'
  return {
    enabled,
    loading,
    current: valid,
    isOwner,
    canVisit: (path) => isOwner || CASHIER_PATHS.includes(path),
  }
}
