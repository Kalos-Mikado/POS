import { useEffect, useRef, useState } from 'react'
import Modal from './Modal'

/**
 * สแกนบาร์โค้ดด้วยกล้อง (ใช้กล้องหลังถ้ามี)
 * - continuous: สแกนต่อเนื่องหลายชิ้นโดยไม่ปิดหน้าต่าง (ใช้ในหน้าขาย)
 * โหลดไลบรารี zxing เฉพาะตอนเปิดใช้งาน เพื่อไม่ให้แอปหลักหนัก
 */
export default function BarcodeScanner({ onDetected, onClose, continuous = false, title = 'สแกนบาร์โค้ด' }) {
  const videoRef = useRef(null)
  const [error, setError] = useState('')
  const [last, setLast] = useState('')
  const lastHit = useRef({ code: '', at: 0 })
  const onDetectedRef = useRef(onDetected)
  onDetectedRef.current = onDetected

  useEffect(() => {
    let controls
    let stopped = false

    ;(async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('เบราว์เซอร์นี้ใช้กล้องไม่ได้ ต้องเปิดผ่าน https หรือ localhost')
        return
      }
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser')
        if (stopped) return
        const reader = new BrowserMultiFormatReader(undefined, { delayBetweenScanAttempts: 150 })
        controls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: 'environment' } } },
          videoRef.current,
          (result) => {
            if (!result) return
            const code = result.getText()
            const now = Date.now()
            // กันอ่านบาร์โค้ดเดิมซ้ำรัวๆ ขณะยังเล็งอยู่
            if (code === lastHit.current.code && now - lastHit.current.at < 1500) return
            lastHit.current = { code, at: now }
            navigator.vibrate?.(60)
            setLast(code)
            onDetectedRef.current(code)
            if (!continuous) controls?.stop()
          },
        )
        if (stopped) controls.stop()
      } catch (e) {
        setError(
          e?.name === 'NotAllowedError'
            ? 'ไม่ได้รับอนุญาตให้ใช้กล้อง กรุณาอนุญาตในการตั้งค่าเบราว์เซอร์'
            : e?.name === 'NotFoundError'
              ? 'ไม่พบกล้องในเครื่องนี้'
              : `เปิดกล้องไม่สำเร็จ: ${e?.message || e}`,
        )
      }
    })()

    return () => {
      stopped = true
      controls?.stop()
    }
  }, [continuous])

  return (
    <Modal title={title} onClose={onClose}>
      {error ? (
        <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>
      ) : (
        <div className="relative overflow-hidden rounded-xl bg-black">
          <video ref={videoRef} className="aspect-[4/3] w-full object-cover" muted playsInline />
          <div className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-lg border-2 border-emerald-400/80" />
        </div>
      )}
      <p className={`mt-3 text-center text-sm text-slate-500 ${error && !last ? 'hidden' : ''}`}>
        {last ? (
          <>
            อ่านได้: <span className="font-mono font-semibold text-slate-800">{last}</span>
          </>
        ) : (
          'เล็งบาร์โค้ดให้อยู่ในกรอบ'
        )}
      </p>
      {continuous && (
        <button className="btn-primary mt-3 w-full" onClick={onClose}>
          เสร็จแล้ว
        </button>
      )}
    </Modal>
  )
}
