// สถานะการเชื่อมต่อคลาวด์ของ "เครื่องนี้" (เก็บใน Local Storage ของเครื่อง)
//
// mode: 'local'  = ใช้เครื่องเดียว ไม่ซิงก์
//       'cloud'  = เป็นส่วนหนึ่งของร้านบนคลาวด์
//       undefined = เพิ่งเปิดครั้งแรก ยังไม่ได้เลือก

const KEY = 'pos-cloud'
const listeners = new Set()

const read = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}')
  } catch {
    return {}
  }
}

let state = read()

export const getCloud = () => state

export function setCloud(patch) {
  state = { ...state, ...patch }
  localStorage.setItem(KEY, JSON.stringify(state))
  listeners.forEach((l) => l())
}

export function resetCloud(patch = {}) {
  state = { ...patch }
  localStorage.setItem(KEY, JSON.stringify(state))
  listeners.forEach((l) => l())
}

export const subscribeCloud = (cb) => (listeners.add(cb), () => listeners.delete(cb))

export const isCloud = () => state.mode === 'cloud'
