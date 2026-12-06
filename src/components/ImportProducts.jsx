import { useState } from 'react'
import Modal from './Modal'
import { applyProductImport, downloadTemplate, parseProductFile } from '../lib/excel'
import { baht } from '../lib/format'

export default function ImportProducts({ onClose }) {
  const [plan, setPlan] = useState(null)
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  const pick = async (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    setError('')
    setPlan(null)
    setFileName(file.name)
    setBusy(true)
    try {
      setPlan(await parseProductFile(file))
    } catch (err) {
      setError(err.message || String(err))
    }
    setBusy(false)
  }

  const apply = async () => {
    setBusy(true)
    try {
      await applyProductImport(plan)
      setDone(true)
    } catch (err) {
      setError(`นำเข้าไม่สำเร็จ: ${err.message}`)
    }
    setBusy(false)
  }

  if (done) {
    return (
      <Modal title="นำเข้าสินค้า" onClose={onClose}>
        <p className="mb-4 text-center text-lg">
          ✅ เพิ่มใหม่ {plan.addCount} รายการ · อัปเดต {plan.updateCount} รายการ
        </p>
        <button className="btn-primary w-full" onClick={onClose}>
          ปิด
        </button>
      </Modal>
    )
  }

  return (
    <Modal title="นำเข้าสินค้าจาก Excel / CSV" onClose={onClose} wide>
      <div className="space-y-3">
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
          <li>
            รองรับไฟล์ <b>.xlsx</b> และ <b>.csv</b> แถวแรกต้องเป็นหัวคอลัมน์ อย่างน้อยต้องมี "ชื่อสินค้า"
          </li>
          <li>สินค้าที่บาร์โค้ดหรือชื่อตรงกับของเดิม จะถูกอัปเดต ไม่สร้างซ้ำ</li>
          <li>ช่องที่เว้นว่าง จะไม่แก้ค่าเดิม · ช่อง "สต็อก" คือยอดที่นับได้จริง</li>
          <li>หมวดหมู่ที่ยังไม่มี จะสร้างให้อัตโนมัติ</li>
        </ul>

        <div className="flex flex-wrap gap-2">
          <label className="btn-primary cursor-pointer">
            📂 เลือกไฟล์
            <input type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={pick} />
          </label>
          <button className="btn-ghost" onClick={downloadTemplate}>
            ⬇️ ดาวน์โหลดไฟล์แม่แบบ
          </button>
        </div>

        {busy && <p className="text-sm text-slate-500">กำลังอ่านไฟล์…</p>}
        {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

        {plan && (
          <>
            <div className="rounded-lg bg-slate-50 p-3 text-sm">
              <div className="font-medium">{fileName}</div>
              <div>
                เพิ่มใหม่ <b className="text-emerald-700">{plan.addCount}</b> · อัปเดต <b className="text-sky-700">{plan.updateCount}</b>
                {plan.newCategories.length > 0 && <> · หมวดใหม่: {plan.newCategories.join(', ')}</>}
              </div>
            </div>

            {plan.errors.length > 0 && (
              <div className="max-h-32 overflow-auto rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                <div className="mb-1 font-medium">ข้ามไป {plan.errors.length} แถว:</div>
                {plan.errors.map((e, i) => (
                  <div key={i}>{e}</div>
                ))}
              </div>
            )}

            <div className="max-h-72 overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-100 text-left">
                  <tr>
                    <th className="p-2"></th>
                    <th className="p-2">ชื่อสินค้า</th>
                    <th className="p-2">หมวด</th>
                    <th className="p-2 text-right">ราคา</th>
                    <th className="p-2 text-right">ทุน</th>
                    <th className="p-2 text-right">สต็อก</th>
                    <th className="p-2">บาร์โค้ด</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {plan.items.map((it) => (
                    <tr key={it.line}>
                      <td className="p-2">
                        <span className={`rounded px-1.5 text-xs ${it.existing ? 'bg-sky-100 text-sky-700' : 'bg-emerald-100 text-emerald-700'}`}>
                          {it.existing ? 'อัปเดต' : 'ใหม่'}
                        </span>
                      </td>
                      <td className="p-2">{it.name}</td>
                      <td className="p-2 text-slate-500">{it.category}</td>
                      <td className="p-2 text-right">{it.price == null ? '–' : baht(it.price)}</td>
                      <td className="p-2 text-right">{it.cost == null ? '–' : baht(it.cost)}</td>
                      <td className="p-2 text-right">
                        {it.stock == null ? '–' : it.existing && it.existing.stock !== it.stock ? `${it.existing.stock} → ${it.stock}` : it.stock}
                      </td>
                      <td className="p-2 font-mono text-xs">{it.barcode}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <button className="btn-primary w-full py-3" disabled={busy || plan.items.length === 0} onClick={apply}>
              ยืนยันนำเข้า {plan.items.length} รายการ
            </button>
          </>
        )}
      </div>
    </Modal>
  )
}
