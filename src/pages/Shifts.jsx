import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { baht, dateTime, toSatang } from '../lib/format'
import { addCashMove, closeShift, openShift, shiftSummary, shiftText, useCurrentShift } from '../lib/shifts'
import { lineReady, sendLine } from '../lib/line'
import { useStaff } from '../hooks/useStaff'
import { getSettings, useSettings } from '../hooks/useSettings'
import PageHeader, { Empty, Section } from '../components/PageHeader'
import Modal from '../components/Modal'

export default function Shifts() {
  const shift = useCurrentShift()
  const [viewing, setViewing] = useState(null)
  const history = useLiveQuery(() => db.shifts.where('status').equals('closed').reverse().sortBy('closedAt').then((l) => l.slice(0, 50)), [])

  return (
    <div className="mx-auto max-w-3xl p-4 pb-10">
      <PageHeader icon="💰" title="กะ / ลิ้นชักเงินสด" desc="เปิดกะก่อนเริ่มขาย ปิดกะตอนเลิกงานแล้วนับเงิน ระบบจะบอกว่าเงินขาดหรือเกิน" />
      <div className="space-y-4">
        {shift === undefined ? null : shift ? <OpenShift shift={shift} /> : <StartShift />}

        <Section title="กะที่ปิดแล้ว" desc="แตะเพื่อดูรายละเอียด">
          {history?.length === 0 && <Empty icon="🗂️" title="ยังไม่มีกะที่ปิด" />}
          <ul className="divide-y divide-slate-100">
            {history?.map((s) => (
              <li key={s.id}>
                <button className="flex w-full items-center gap-3 py-2 text-left hover:bg-slate-50" onClick={() => setViewing(s)}>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">{dateTime(s.openedAt)} – {dateTime(s.closedAt).split(' ').pop()}</div>
                    <div className="truncate text-xs text-slate-500">
                      {s.closedBy || '-'}
                      {s.deviceName ? ` · ${s.deviceName}` : ''} · {s.bills} บิล
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-semibold">฿{baht(s.sales)}</div>
                    <DiffBadge diff={s.diff} />
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      </div>
      {viewing && (
        <Modal title="สรุปกะ" onClose={() => setViewing(null)}>
          <SummaryTable s={viewing} counted />
        </Modal>
      )}
    </div>
  )
}

const DiffBadge = ({ diff }) => (
  <span className={`text-xs font-medium ${diff === 0 ? 'text-emerald-700' : diff > 0 ? 'text-sky-700' : 'text-rose-600'}`}>
    {diff === 0 ? 'เงินตรง' : diff > 0 ? `เกิน ฿${baht(diff)}` : `ขาด ฿${baht(-diff)}`}
  </span>
)

function StartShift() {
  const staff = useStaff()
  const [cash, setCash] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Section title="ยังไม่ได้เปิดกะ" desc="นับเงินทอนในลิ้นชักตอนเริ่มงาน แล้วใส่จำนวนด้านล่าง">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          await openShift({ openingCash: toSatang(cash), staffName: staff.current?.name })
          setBusy(false)
        }}
      >
        <div className="min-w-40 flex-1">
          <label className="label">เงินทอนตั้งต้น (บาท)</label>
          <input className="input text-lg" inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} placeholder="เช่น 1000" autoFocus />
        </div>
        <button className="btn-primary py-2.5" disabled={busy}>
          ▶️ เปิดกะ
        </button>
      </form>
    </Section>
  )
}

function useSummary(shift) {
  const orders = useLiveQuery(() => db.orders.where('shiftId').equals(shift.id).count(), [shift.id])
  const [sum, setSum] = useState(null)
  useEffect(() => {
    shiftSummary(shift).then(setSum)
  }, [shift, orders])
  return sum
}

function OpenShift({ shift }) {
  const staff = useStaff()
  const [s] = useSettings()
  const sum = useSummary(shift)
  const [move, setMove] = useState(null) // 'in' | 'out'
  const [closing, setClosing] = useState(false)

  return (
    <Section
      title={
        <span className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> กะเปิดอยู่
        </span>
      }
      desc={`เปิดเมื่อ ${dateTime(shift.openedAt)} โดย ${shift.openedBy || '-'}`}
      className="border-emerald-300"
    >
      {sum && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="ยอดขาย" value={`฿${baht(sum.sales)}`} sub={`${sum.bills} บิล`} />
          <Stat label="ขายเงินสด" value={`฿${baht(sum.cashSales)}`} />
          <Stat label="โอน/พร้อมเพย์" value={`฿${baht(sum.transferSales)}`} />
          <Stat label="เงินในลิ้นชักควรมี" value={`฿${baht(sum.expectedCash)}`} strong />
        </div>
      )}
      {shift.cashMoves?.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-lg bg-slate-50 px-3 text-sm">
          {shift.cashMoves.map((m, i) => (
            <li key={i} className="flex justify-between py-1.5">
              <span>
                {m.amount > 0 ? 'นำเงินเข้า' : 'นำเงินออก'} {m.note && <span className="text-slate-500">· {m.note}</span>}
                <span className="block text-xs text-slate-400">
                  {dateTime(m.at)} {m.by && `· ${m.by}`}
                </span>
              </span>
              <span className={m.amount > 0 ? 'text-emerald-700' : 'text-rose-600'}>
                {m.amount > 0 ? '+' : '−'}฿{baht(Math.abs(m.amount))}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <button className="btn-ghost" onClick={() => setMove('in')}>
          ➕ นำเงินเข้า
        </button>
        <button className="btn-ghost" onClick={() => setMove('out')}>
          ➖ นำเงินออก
        </button>
        <button className="btn-danger ml-auto" onClick={() => setClosing(true)}>
          ⏹ ปิดกะ / นับเงิน
        </button>
      </div>
      {move && (
        <CashMoveModal
          type={move}
          onClose={() => setMove(null)}
          onSave={async (amount, note) => {
            await addCashMove(shift.id, { amount: move === 'in' ? amount : -amount, note, staffName: staff.current?.name })
            setMove(null)
          }}
        />
      )}
      {closing && sum && <CloseModal shift={shift} sum={sum} shopName={s.shopName} onClose={() => setClosing(false)} />}
    </Section>
  )
}

const Stat = ({ label, value, sub, strong }) => (
  <div className={`rounded-lg p-2 ${strong ? 'bg-emerald-50' : 'bg-slate-50'}`}>
    <div className="text-xs text-slate-500">{label}</div>
    <div className={`font-semibold ${strong ? 'text-lg text-emerald-800' : ''}`}>{value}</div>
    {sub && <div className="text-xs text-slate-400">{sub}</div>}
  </div>
)

function CashMoveModal({ type, onClose, onSave }) {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  return (
    <Modal title={type === 'in' ? 'นำเงินเข้าลิ้นชัก' : 'นำเงินออกจากลิ้นชัก'} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (toSatang(amount) > 0) onSave(toSatang(amount), note.trim())
        }}
      >
        <div>
          <label className="label">จำนวนเงิน (บาท)</label>
          <input className="input text-lg" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
        </div>
        <div>
          <label className="label">เหตุผล</label>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={type === 'in' ? 'เช่น แลกเหรียญเพิ่ม' : 'เช่น จ่ายค่าน้ำแข็ง'} />
        </div>
        <button className="btn-primary w-full">บันทึก</button>
      </form>
    </Modal>
  )
}

function CloseModal({ shift, sum, shopName, onClose }) {
  const staff = useStaff()
  const [counted, setCounted] = useState('')
  const [note, setNote] = useState('')
  const [done, setDone] = useState(null)
  const [lineMsg, setLineMsg] = useState('')
  const diff = counted === '' ? null : toSatang(counted) - sum.expectedCash

  const submit = async (e) => {
    e.preventDefault()
    if (counted === '') return
    const closed = await closeShift(shift.id, { countedCash: toSatang(counted), note: note.trim(), staffName: staff.current?.name })
    setDone(closed)
    if (closed && lineReady() && getSettings().lineShiftClose) {
      setLineMsg('กำลังส่งสรุปเข้า LINE…')
      sendLine(shiftText(shopName, closed)).then(
        () => setLineMsg('✅ ส่งสรุปเข้า LINE แล้ว'),
        (err) => setLineMsg(`ส่ง LINE ไม่สำเร็จ: ${err.message}`),
      )
    }
  }

  if (done)
    return (
      <Modal title="ปิดกะเรียบร้อย" onClose={onClose}>
        <SummaryTable s={done} counted />
        {lineMsg && <p className="mt-3 text-sm text-slate-600">{lineMsg}</p>}
        <button className="btn-primary mt-4 w-full" onClick={onClose}>
          ตกลง
        </button>
      </Modal>
    )

  return (
    <Modal title="ปิดกะ / นับเงิน" onClose={onClose}>
      <form className="space-y-3" onSubmit={submit}>
        <SummaryTable s={{ ...shift, ...sum }} />
        <div>
          <label className="label">นับเงินสดในลิ้นชักได้ (บาท)</label>
          <input className="input text-xl" inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} autoFocus />
        </div>
        {diff != null && (
          <div className={`rounded-lg p-2 text-center font-semibold ${diff === 0 ? 'bg-emerald-50 text-emerald-700' : diff > 0 ? 'bg-sky-50 text-sky-700' : 'bg-rose-50 text-rose-700'}`}>
            {diff === 0 ? '✅ เงินตรง' : diff > 0 ? `เงินเกิน ฿${baht(diff)}` : `เงินขาด ฿${baht(-diff)}`}
          </div>
        )}
        <div>
          <label className="label">หมายเหตุ (ถ้ามี)</label>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <button className="btn-danger w-full py-3" disabled={counted === ''}>
          ยืนยันปิดกะ
        </button>
      </form>
    </Modal>
  )
}

function SummaryTable({ s, counted }) {
  const rows = [
    ['เงินทอนตั้งต้น', s.openingCash],
    ['+ ขายเงินสด', s.cashSales],
    s.cashIn ? ['+ นำเงินเข้า', s.cashIn] : null,
    s.cashOut ? ['− นำเงินออก', -s.cashOut] : null,
    ['= เงินสดที่ควรมี', s.expectedCash, true],
  ].filter(Boolean)
  return (
    <div className="space-y-2 text-sm">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-slate-50 p-2">
          ยอดขาย <b className="block text-base">฿{baht(s.sales)}</b>
          <span className="text-xs text-slate-500">
            {s.bills} บิล{s.voids ? ` · ยกเลิก ${s.voids}` : ''}
          </span>
        </div>
        <div className="rounded-lg bg-slate-50 p-2">
          โอน/พร้อมเพย์ <b className="block text-base">฿{baht(s.transferSales)}</b>
          {s.discounts > 0 && <span className="text-xs text-slate-500">ส่วนลดรวม ฿{baht(s.discounts)}</span>}
        </div>
      </div>
      <table className="w-full">
        <tbody>
          {rows.map(([label, v, bold]) => (
            <tr key={label} className={bold ? 'border-t border-slate-200 font-semibold' : ''}>
              <td className="py-1">{label}</td>
              <td className="py-1 text-right">฿{baht(v)}</td>
            </tr>
          ))}
          {counted && (
            <>
              <tr>
                <td className="py-1">นับได้จริง</td>
                <td className="py-1 text-right">฿{baht(s.countedCash)}</td>
              </tr>
              <tr>
                <td className="py-1">ผลต่าง</td>
                <td className="py-1 text-right">
                  <DiffBadge diff={s.diff} />
                </td>
              </tr>
            </>
          )}
        </tbody>
      </table>
      {counted && (
        <p className="text-xs text-slate-500">
          {s.deviceName ? `${s.deviceName} · ` : ''}เปิด {dateTime(s.openedAt)} ({s.openedBy || '-'}) · ปิด {dateTime(s.closedAt)} ({s.closedBy || '-'})
          {s.note ? ` · ${s.note}` : ''}
        </p>
      )}
    </div>
  )
}
