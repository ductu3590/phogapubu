'use client'

import { orderCallerLabel } from '@/lib/order-caller'
import { useAutoPrint } from '@/lib/print/use-auto-print'

export type SlipItem = {
  // key: order_items.id (đơn thường) hoặc chỉ số trong snapshot ('0','1'…) với đặt trước — để chia phiếu theo trạm.
  key: string
  // Món đã xoá khỏi menu thì null → phiếu bếp ra trạm mặc định.
  menuItemId: string | null
  name: string
  quantity: number
  price: number
  note: string | null
  toppings: { name: string; price: number }[]
  isGift: boolean
}

export type OrderSlip = {
  storeName: string
  storePhone: string | null
  storeAddress?: string | null
  tableLabel: string
  createdAt: string
  orderNote: string | null
  orderTotal: number
  sessionTotal: number
  orderSource: string
  // Tên người gọi (nhân viên / thu ngân); không đọc được thì null và phiếu dùng nhãn cũ.
  callerName?: string | null
  items: SlipItem[]
  preorderPrintKind?: 'original' | 'adjustment' | 'reprint'
  preorderRevision?: number
  // Món gọi trước giờ hẹn của khách đặt bàn: bếp làm theo giờ khách đến nên cả hai liên đều in.
  reservation?: { customerName: string; arrivalAt: string; partySize: number | null } | null
}

const dong = (n: number) => n.toLocaleString('vi-VN')

const gio = (iso: string) =>
  new Date(iso).toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })

const gioDen = (iso: string) => {
  // Ghép tay từng phần: bản ICU mỗi nơi in ngày một kiểu (30/12, 30-12).
  const phan = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(iso)).map((p) => [p.type, p.value]),
  )
  return `${phan.hour}:${phan.minute} · ${phan.day}/${phan.month}`
}

function KhachDat({ slip }: { slip: OrderSlip }) {
  const r = slip.reservation
  if (!r) return null
  return (
    <div className="khachdat">
      <div className="gioden">KHÁCH ĐẾN {gioDen(r.arrivalAt)}</div>
      <div className="to">{r.customerName}{r.partySize ? ` · ${r.partySize} khách` : ''}</div>
    </div>
  )
}

const donGia = (it: SlipItem) => it.isGift ? 0 : it.price + it.toppings.reduce((s, t) => s + t.price, 0)

// CSS dùng chung cho cả hai liên (trình duyệt in cả hai; phần mềm in mỗi liên một việc).
export function SlipStyles() {
  return (
    <style>{`
        @page { size: 80mm auto; margin: 3mm; }
        @media print {
          .no-print { display: none !important; }
          html, body { background: #fff; }
          .lien + .lien { page-break-before: always; }
        }
        .lien { width: 72mm; margin: 0 auto 10mm; color: #000;
                font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
                font-size: 12px; line-height: 1.35; }
        .lien hr { border: none; border-top: 1px dashed #000; margin: 6px 0; }
        .row { display: flex; justify-content: space-between; gap: 6px; }
        .row .name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
        .row .num { flex-shrink: 0; text-align: right; }
        .tieude { text-align: center; font-weight: 700; font-size: 15px; }
        .ban { text-align: center; font-weight: 700; font-size: 20px; margin: 4px 0; }
        .to { font-size: 15px; font-weight: 700; }
        .khachdat { border: 2px solid #000; padding: 4px 6px; margin: 4px 0; text-align: center; overflow-wrap: anywhere; }
        .gioden { font-size: 17px; font-weight: 700; }
        .ghichu { font-style: italic; }
        .diachi { text-align: center; overflow-wrap: anywhere; }
      `}</style>
  )
}

// ── LIÊN 1: PHIẾU BẾP — chữ to, chỉ thứ bếp cần. Mặc định vẫn in giá (quyết định 2026-09-23 để hai liên
//    cùng nội dung tiền); showPrices=false dùng cho chế độ phần mềm in, nơi bếp không cần thấy tiền.
//    Món tặng vẫn in vì bếp vẫn phải làm. ──
export function KitchenSlip({
  slip,
  stationName,
  showPrices = true,
}: {
  slip: OrderSlip
  stationName?: string | null
  showPrices?: boolean
}) {
  const tieuDe =
    slip.preorderPrintKind === 'adjustment' ? 'PHIẾU ĐIỀU CHỈNH' : slip.preorderPrintKind === 'reprint' ? 'PHIẾU BẾP · IN LẠI' : 'PHIẾU BẾP'
  return (
    <div className="lien">
      <p className="tieude">{stationName ? `${tieuDe} · ${stationName}` : tieuDe}</p>
      <p className="ban">{slip.tableLabel}</p>
      <KhachDat slip={slip} />
      <div className="row">
        <span>{gio(slip.createdAt)}</span>
        <span>{slip.preorderRevision ? `Đặt trước · v${slip.preorderRevision}` : orderCallerLabel(slip.orderSource, slip.callerName, 'Khách tự gọi')}</span>
      </div>
      <hr />
      {slip.items.map((it, i) => (
        <div key={i} style={{ marginBottom: 4 }}>
          <div className="row to">
            <span className="name">{it.name}</span>
            <span className="num">{showPrices ? `x${it.quantity} · ${dong(donGia(it) * it.quantity)}` : `x${it.quantity}`}</span>
          </div>
          {it.toppings.length > 0 && (
            <div style={{ paddingLeft: 8 }}>+ {it.toppings.map((t) => t.name).join(', ')}</div>
          )}
          {it.note && <div className="ghichu" style={{ paddingLeft: 8 }}>* {it.note}</div>}
        </div>
      ))}
      {slip.orderNote && (
        <>
          <hr />
          <p className="ghichu">Ghi chú đơn: {slip.orderNote}</p>
        </>
      )}
      {showPrices && (
        <>
          <hr />
          <div className="row to">
            <span>Tổng phiếu</span>
            <span className="num">{dong(slip.orderTotal)}</span>
          </div>
        </>
      )}
      <hr />
      <p style={{ textAlign: 'center' }}>— hết phiếu bếp —</p>
    </div>
  )
}

// ── LIÊN 2: PHIẾU BÀN — đặt ở bàn khách, THẬT NGẮN: tên quán, bàn, món (có ô tick để nhân viên
//    gạch khi bưng ra), tiền. Địa chỉ/SĐT/lời dặn dài nằm ở hoá đơn thanh toán, không ở đây. ──
export function TableSlip({ slip }: { slip: OrderSlip }) {
  return (
    <div className="lien">
      <p className="tieude">{slip.storeName}{slip.preorderPrintKind === 'reprint' ? ' · IN LẠI' : ''}</p>
      <div className="row to">
        <span>{slip.tableLabel}</span>
        <span className="num">{gio(slip.createdAt)}</span>
      </div>
      <KhachDat slip={slip} />
      <hr />
      {slip.items.map((it, i) => (
        <div key={i} style={{ marginBottom: 2 }}>
          <div className="row">
            <span className="name">
              ☐ {it.name} x{it.quantity}
              {it.isGift && ' (Tặng)'}
            </span>
            <span className="num">{dong(donGia(it) * it.quantity)}</span>
          </div>
          {it.toppings.length > 0 && (
            <div style={{ paddingLeft: 12 }}>+ {it.toppings.map((t) => t.name).join(', ')}</div>
          )}
          {it.note && <div className="ghichu" style={{ paddingLeft: 12 }}>* {it.note}</div>}
        </div>
      ))}
      <hr />
      <div className="row to">
        <span>Lần này</span>
        <span className="num">{dong(slip.orderTotal)}</span>
      </div>
      <div className="row">
        <span>Cả bàn (tạm tính)</span>
        <span className="num">{dong(slip.sessionTotal)}</span>
      </div>
      <hr />
      <p style={{ textAlign: 'center', fontSize: 11 }}>Chưa thanh toán · gạch ☐ khi đã bưng ra</p>
      <p style={{ textAlign: 'center', fontSize: 11 }}>MEVO · mevo.vn</p>
    </div>
  )
}

export default function PrintOrder({ slip, kitchenOnly = false }: { slip: OrderSlip; kitchenOnly?: boolean }) {
  useAutoPrint()

  return (
    <>
      <SlipStyles />

      <div className="no-print" style={{ padding: 12, textAlign: 'center' }}>
        <button
          onClick={() => window.print()}
          style={{
            padding: '10px 18px',
            borderRadius: 10,
            border: 'none',
            background: '#f97316',
            color: '#fff',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {kitchenOnly ? '🖨️ In lại phiếu bếp' : '🖨️ In lại 2 liên'}
        </button>
      </div>

      <KitchenSlip slip={slip} />
      {!kitchenOnly && <TableSlip slip={slip} />}
    </>
  )
}
