import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { promptPayPayload } from '../lib/promptpay'

export default function PromptPayQR({ id, amount, size = 220 }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let alive = true
    QRCode.toDataURL(promptPayPayload(id, amount), { width: size, margin: 1 })
      .then((url) => alive && setSrc(url))
      .catch(() => alive && setSrc(''))
    return () => {
      alive = false
    }
  }, [id, amount, size])
  return src ? <img src={src} width={size} height={size} alt="QR พร้อมเพย์" className="mx-auto" /> : null
}
