// สร้าง payload QR พร้อมเพย์ (มาตรฐาน EMVCo / ธปท.) แบบไม่พึ่งไลบรารีภายนอก

const f = (id, value) => id + String(value.length).padStart(2, '0') + value

function crc16(str) {
  // CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF)
  let crc = 0xffff
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1
      crc &= 0xffff
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}

export function isValidPromptPayId(id) {
  const digits = String(id || '').replace(/\D/g, '')
  return digits.length === 10 || digits.length === 13 || digits.length === 15
}

/**
 * @param {string} id เบอร์มือถือ 10 หลัก / เลขบัตรประชาชน-เลขผู้เสียภาษี 13 หลัก / e-Wallet 15 หลัก
 * @param {number} amountSatang ยอดเงินเป็นสตางค์
 */
export function promptPayPayload(id, amountSatang) {
  const target = String(id).replace(/\D/g, '')
  let type, value
  if (target.length >= 15) {
    type = '03'
    value = target
  } else if (target.length >= 13) {
    type = '02'
    value = target
  } else {
    type = '01'
    value = ('0000000000000' + target.replace(/^0/, '66')).slice(-13)
  }
  const amount = amountSatang > 0 ? (amountSatang / 100).toFixed(2) : null
  const data =
    f('00', '01') +
    f('01', amount ? '12' : '11') +
    f('29', f('00', 'A000000677010111') + f(type, value)) +
    f('58', 'TH') +
    f('53', '764') +
    (amount ? f('54', amount) : '') +
    '6304'
  return data + crc16(data)
}
