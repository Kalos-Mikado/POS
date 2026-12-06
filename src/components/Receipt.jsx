import { shortId } from '../cloud/ids'
import { createPortal } from 'react-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { baht, dateTime } from '../lib/format'
import { useSettings } from '../hooks/useSettings'
import Modal from './Modal'

const METHOD = { cash: 'เงินสด', promptpay: 'พร้อมเพย์' }

function ReceiptBody({ order, items, s }) {
  return (
    <div className="font-mono text-[12px] leading-snug text-black">
      <div className="text-center">
        <div className="text-[15px] font-bold">{s.shopName}</div>
        {s.shopAddress && <div>{s.shopAddress}</div>}
        {s.shopPhone && <div>โทร {s.shopPhone}</div>}
        {s.taxId && <div>เลขผู้เสียภาษี {s.taxId}</div>}
      </div>
      <div className="my-1 border-t border-dashed border-black" />
      <div className="flex justify-between">
        <span>บิล #{shortId(order.id)}</span>
        <span>{dateTime(order.createdAt)}</span>
      </div>
      {order.staffName && <div>พนักงาน: {order.staffName}</div>}
      {order.customerName && <div>ลูกค้า: {order.customerName}</div>}
      {order.status === 'void' && <div className="text-center font-bold">*** ยกเลิกแล้ว ***</div>}
      <div className="my-1 border-t border-dashed border-black" />
      {items.map((it) => (
        <div key={it.id}>
          <div>{it.name}</div>
          <div className="flex justify-between pl-2">
            <span>
              {it.qty} x {baht(it.price)}
            </span>
            <span>{baht(it.qty * it.price)}</span>
          </div>
        </div>
      ))}
      <div className="my-1 border-t border-dashed border-black" />
      <Row label="รวม" value={baht(order.subtotal)} />
      {(order.promos || []).map((p) => (
        <Row key={p.id} label={`โปร: ${p.name}`} value={`-${baht(p.amount)}`} />
      ))}
      {order.discount > 0 && <Row label="ส่วนลด" value={`-${baht(order.discount)}`} />}
      {order.pointDiscount > 0 && <Row label={`ใช้แต้ม ${order.pointsRedeemed}`} value={`-${baht(order.pointDiscount)}`} />}
      <Row label="ยอดสุทธิ" value={baht(order.total)} bold />
      {order.vat > 0 && (
        <>
          <Row label={`มูลค่าก่อน VAT`} value={baht(order.total - order.vat)} />
          <Row label={`VAT ${order.vatRate}%`} value={baht(order.vat)} />
        </>
      )}
      <Row label={`รับ (${METHOD[order.method] || order.method})`} value={baht(order.paid)} />
      {order.change > 0 && <Row label="เงินทอน" value={baht(order.change)} />}
      {order.customerId && (order.pointsEarned > 0 || order.pointsRedeemed > 0) && (
        <>
          <div className="my-1 border-t border-dashed border-black" />
          {order.pointsEarned > 0 && <Row label="แต้มที่ได้รับ" value={`+${order.pointsEarned}`} />}
          {order.pointsBalance != null && <Row label="แต้มคงเหลือ" value={order.pointsBalance} />}
        </>
      )}
      <div className="my-1 border-t border-dashed border-black" />
      {s.receiptFooter && <div className="text-center">{s.receiptFooter}</div>}
    </div>
  )
}

const Row = ({ label, value, bold }) => (
  <div className={`flex justify-between ${bold ? 'text-[14px] font-bold' : ''}`}>
    <span>{label}</span>
    <span>{value}</span>
  </div>
)

/** แสดงใบเสร็จในหน้าต่าง พร้อมปุ่มพิมพ์ (พิมพ์ตามขนาดกระดาษที่ตั้งไว้) */
export default function ReceiptModal({ orderId, onClose, extraActions }) {
  const [s] = useSettings()
  const data = useLiveQuery(async () => {
    const order = await db.orders.get(orderId)
    const items = await db.orderItems.where({ orderId }).toArray()
    return { order, items }
  }, [orderId])

  if (!data?.order) return null
  const width = `${s.paperWidth}mm`

  return (
    <Modal title="ใบเสร็จ" onClose={onClose}>
      <div className="mx-auto rounded border border-slate-200 bg-white p-3 shadow-inner" style={{ maxWidth: s.paperWidth === 80 ? 320 : 240 }}>
        <ReceiptBody order={data.order} items={data.items} s={s} />
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        {extraActions}
        <button className="btn-primary" onClick={() => window.print()}>
          🖨️ พิมพ์
        </button>
      </div>
      {createPortal(
        <div id="print-area" style={{ width, padding: '2mm 3mm' }}>
          <style>{`@page { size: ${width} auto; margin: 0; }`}</style>
          <ReceiptBody order={data.order} items={data.items} s={s} />
        </div>,
        document.body,
      )}
    </Modal>
  )
}
