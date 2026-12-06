import { useEffect, useState } from 'react'
import { initial } from '../lib/format'

/** แสดงรูปสินค้าที่เก็บเป็น Blob ใน IndexedDB (ถ้าไม่มีรูป แสดงตัวอักษรแรกแทน) */
export default function ProductThumb({ product, className = 'h-16 w-16' }) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    if (!(product.image instanceof Blob)) return setUrl(null)
    const u = URL.createObjectURL(product.image)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [product.image])

  return url ? (
    <img src={url} alt="" className={`${className} rounded-lg object-cover`} />
  ) : (
    <div className={`${className} flex items-center justify-center rounded-lg bg-emerald-50 text-2xl font-bold text-emerald-700`}>
      {initial(product.name)}
    </div>
  )
}

/** ย่อรูปก่อนเก็บ เพื่อไม่ให้ฐานข้อมูลบวม */
export async function shrinkImage(file, max = 320) {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height)
  return new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.8))
}
