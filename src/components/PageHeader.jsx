/** หัวหน้าจอแบบเดียวกันทุกหน้า: ชื่อ + คำอธิบายสั้นๆ ว่าหน้านี้ทำอะไร + ปุ่มหลัก */
export default function PageHeader({ icon, title, desc, children }) {
  return (
    <div className="mb-4 flex flex-wrap items-start gap-3">
      <div className="mr-auto min-w-0">
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
          {icon && <span aria-hidden>{icon}</span>}
          {title}
        </h1>
        {desc && <p className="mt-0.5 text-sm text-slate-500">{desc}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}

/** การ์ดหัวข้อในหน้า (ใช้แทน section card เดิม) */
export function Section({ title, desc, children, className = '', actions }) {
  return (
    <section className={`card space-y-3 p-4 ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start gap-2">
          <div className="mr-auto">
            {title && <h2 className="font-semibold text-slate-900">{title}</h2>}
            {desc && <p className="text-sm text-slate-500">{desc}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  )
}

/** ข้อความอธิบายตอนยังไม่มีข้อมูล พร้อมบอกว่าต้องทำอะไรต่อ */
export function Empty({ icon = '📭', title, hint, children }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
      <div className="text-4xl">{icon}</div>
      <div className="font-medium text-slate-700">{title}</div>
      {hint && <p className="max-w-sm text-sm text-slate-500">{hint}</p>}
      {children}
    </div>
  )
}
