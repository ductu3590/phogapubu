import type { CSSProperties } from 'react'
import type { SessionsBill } from '@/lib/actions/table-session'
import type { BillQr } from '@/lib/bill-qr'
import { DEFAULT_BILL_FOOTER, type BillBlock, type BillSize, type BillTemplate } from '@/lib/bill-template'
import { paidStamp, paymentRows } from '@/lib/collect-payment'
import VietQrCode from '@/components/vietqr-code'

// Từng khối của hoá đơn 80mm. Thứ tự, vạch ngang và số tiền do print-bill.tsx quyết; ở đây chỉ vẽ.

// 44mm vì khung SVG có lề 4 module mỗi bên: mã nhỏ nhất (33 module) ở 44mm có phần mã 35,4mm; ở 42mm chỉ 33,8mm.
export const QR_PRINT_MM = 44

const PX: Record<BillSize, number> = { sm: 11, md: 12, lg: 15, xl: 20 }
/** Trong cụm món và tổng tiền: dòng phụ nhỏ hơn dòng chính 1px, dòng tổng cộng lớn hơn 3px. */
const phu = (s: BillSize) => PX[s] - 1
const tong = (s: BillSize) => PX[s] + 3

const dong = (n: number) => n.toLocaleString('vi-VN')

// Thời gian khách ngồi, vd "1g 20p" — chỉ để thu ngân/khách đối chiếu, không dùng tính tiền.
const thoiGianNgoi = (tuIso: string, denIso: string) => {
  const ph = Math.round((new Date(denIso).getTime() - new Date(tuIso).getTime()) / 60000)
  if (!Number.isFinite(ph) || ph < 1) return null
  return ph >= 60 ? `${Math.floor(ph / 60)}g ${ph % 60}p` : `${ph}p`
}

// Chốt giờ Việt Nam: máy chủ chạy giờ UTC, để trống thì chữ máy chủ vẽ lệch 7 tiếng và khác chữ trình duyệt vẽ.
const gio = (iso: string) =>
  new Date(iso).toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })

/** Khung "ĐÃ THANH TOÁN" / "GHI NỢ …": khách và thu ngân phân biệt được với tờ tạm tính. Không thuộc mẫu, quán không tắt được. */
export function PaidStamp({ bill, testMode }: { bill: SessionsBill; testMode: boolean }) {
  const text = testMode ? null : paidStamp(bill.payments)
  return text && (
    <div style={{ margin: '6px 0', border: '2px solid #000', padding: '3px 6px', textAlign: 'center', fontSize: 15, fontWeight: 700 }}>{text}</div>
  )
}

const kieu = (b: BillBlock): CSSProperties => ({
  textAlign: b.align === 'spread' ? undefined : b.align,
  fontSize: PX[b.size],
  fontWeight: b.bold ? 700 : 400,
})

/** Số liệu cụm Bàn – Món – Tổng tiền, print-bill.tsx tính sẵn. */
export type BillCoreData = {
  sessions: SessionsBill['sessions']
  nhieuMam: boolean
  soMon: number
  giamGia: number
  tienHang: number
  nhanGiam: string
}
export type BillBlockContext = {
  bill: SessionsBill
  template: BillTemplate
  data: BillCoreData
  qr: BillQr | null
  testMode: boolean
}

/** Khối có gì để in không: mẫu cho hiện VÀ có nội dung (quán chưa có địa chỉ thì không có dòng địa chỉ). */
export function blockHasContent(b: BillBlock, { bill, qr, testMode }: BillBlockContext): boolean {
  switch (b.id) {
    case 'store_name':
    case 'core':
      return true
    case 'title':
      // Phiếu in thử luôn phải ghi rõ là in thử, kẻo bị đưa cho khách như hoá đơn thật.
      return testMode || b.show
    case 'address':
      return b.show && !!bill.store.address?.trim()
    case 'phone':
      return b.show && !!bill.store.phone?.trim()
    case 'qr':
      return b.show && !!qr && !testMode
    default:
      return b.show
  }
}

/** first = khối đứng đầu tờ: không vẽ vạch phía trên. */
export function BillBlockView({ block: b, first, ctx }: { block: BillBlock; first: boolean; ctx: BillBlockContext }) {
  const { bill, qr, testMode, data } = ctx
  switch (b.id) {
    case 'store_name':
      return <div style={kieu(b)}>{bill.store.name}</div>
    case 'address':
      return <div className="diachi" style={kieu(b)}>{bill.store.address?.trim()}</div>
    case 'phone':
      return <div style={kieu(b)}>ĐT: {bill.store.phone?.trim()}</div>
    case 'title':
      return (
        <>
          {!first && <hr />}
          <div style={kieu(b)}>{testMode ? 'PHIẾU IN THỬ' : data.nhieuMam ? 'HOÁ ĐƠN TỔNG' : 'HOÁ ĐƠN'}</div>
        </>
      )
    case 'printed_at':
      return b.align === 'spread' ? (
        <div className="row" style={kieu(b)}>
          <span className="name">In lúc</span>
          <span className="num">{gio(bill.printed_at)}</span>
        </div>
      ) : (
        <div style={kieu(b)}>In lúc {gio(bill.printed_at)}</div>
      )
    case 'core':
      return <BillCore first={first} ctx={ctx} />
    case 'qr':
      return qr && (
        <div className="qr">
          <div style={{ fontWeight: 700 }}>Chuyển khoản {dong(qr.amount)}đ</div>
          <VietQrCode payload={qr.payload} size={`${QR_PRINT_MM}mm`} />
          <div>{qr.bankName} · {qr.accountNumber}</div>
          <div>{qr.accountName}</div>
          <div>Nội dung: {qr.memo}</div>
        </div>
      )
    case 'footer':
      return (
        <>
          {!first && <hr />}
          {/* pre-wrap: xuống dòng và khoảng trắng quán gõ ở lời cuối được giữ nguyên trên giấy. */}
          <div style={{ ...kieu(b), whiteSpace: 'pre-wrap' }}>
            {testMode && b.text === DEFAULT_BILL_FOOTER ? 'Không phải hoá đơn — không tạo đơn' : b.text}
          </div>
        </>
      )
  }
}

/** Bàn → Món → Tổng tiền: luôn liền nhau, luôn in đủ, mẫu chỉ chỉnh được cỡ chữ và phần giờ vào bàn. */
function BillCore({ first, ctx: { bill, template, data } }: { first: boolean; ctx: BillBlockContext }) {
  const { table, itemSize, totalSize } = template.core
  const { sessions, nhieuMam, soMon, giamGia, tienHang, nhanGiam } = data
  return (
    <>
      {sessions.map((s, si) => {
        const ngoi = thoiGianNgoi(s.opened_at, bill.printed_at)
        return (
          <div key={s.session_id}>
            {!(first && si === 0) && <hr />}
            <div style={{ fontSize: PX[table.size], fontWeight: table.bold ? 700 : 400 }}>
              {s.tables}
              {s.is_open_ordering && nhieuMam ? ' (mâm)' : ''}
            </div>
            {table.showTime && (
              <div style={{ fontSize: phu(table.size) }}>
                Mở lúc {gio(s.opened_at)}
                {ngoi && <> · Ngồi {ngoi}</>}
              </div>
            )}
            <div style={{ marginTop: 4, fontSize: PX[itemSize] }}>
              {s.items.map((it, i) => (
                <div key={i}>
                  <div className="row">
                    <span className="name">{it.name}</span>
                    <span className="num">{dong(it.line_total)}</span>
                  </div>
                  <div style={{ fontSize: phu(itemSize), paddingLeft: 8 }}>
                    {it.void_type ? (
                      // Chỉ còn món tặng (0đ). Lý do chỉ để báo cáo, không in cho khách.
                      <>{it.quantity} × TẶNG</>
                    ) : (
                      <>{it.quantity} × {dong(it.price)}{it.is_gift && ' · Tặng'}</>
                    )}
                  </div>
                </div>
              ))}
              {s.items.length === 0 && <div style={{ fontSize: phu(itemSize) }}>(chưa gọi món)</div>}
            </div>
            {(s.qty_changes?.length ?? 0) > 0 && (
              <div style={{ marginTop: 4, fontSize: phu(itemSize) }}>
                <div style={{ fontWeight: 700 }}>Điều chỉnh số lượng:</div>
                {s.qty_changes!.map((c, i) => (
                  <div key={i} style={{ paddingLeft: 8 }}>
                    {c.name}: {c.old_quantity} → {c.new_quantity}
                  </div>
                ))}
              </div>
            )}
            {nhieuMam && (
              <div className="row" style={{ marginTop: 3, fontSize: PX[totalSize] }}>
                <span className="name">Cộng {s.tables}</span>
                <span className="num">{dong(s.subtotal)}</span>
              </div>
            )}
          </div>
        )
      })}

      {/* Bill không có mâm nào mà cụm này đứng đầu tờ thì vạch này cũng là vạch đầu tờ. */}
      {!(first && sessions.length === 0) && <hr />}
      <div style={{ fontSize: PX[totalSize] }}>
        <div className="row" style={{ fontSize: phu(totalSize) }}>
          <span className="name">Tổng số món</span>
          <span className="num">{soMon}</span>
        </div>
        {giamGia > 0 && (
          <>
            <div className="row" style={{ marginTop: 2 }}>
              <span className="name">Tổng tiền hàng</span>
              <span className="num">{dong(tienHang)}</span>
            </div>
            <div className="row">
              <span className="name">Giảm giá{nhanGiam ? ` (${nhanGiam})` : ''}</span>
              <span className="num">-{dong(giamGia)}</span>
            </div>
          </>
        )}
        <div className="row" style={{ fontSize: tong(totalSize), fontWeight: 700, marginTop: 2 }}>
          <span className="name">{giamGia > 0 ? 'Khách cần trả' : 'TỔNG CỘNG'}</span>
          <span className="num">{dong(bill.grand_total)}đ</span>
        </div>
        {/* Mig 112a: in lại bill đã thu → từng khoản, tiền khách đưa, tiền thối. Bill chưa thu: không có dòng nào. */}
        {paymentRows({ payments: bill.payments, cashGiven: bill.cash_given, changeAmount: bill.change_amount, debtCustomerName: bill.debt_customer_name ?? null }).map((p) => (
          <div key={p.label} className="row">
            <span className="name">{p.label}</span>
            <span className="num">{dong(p.amount)}</span>
          </div>
        ))}
      </div>
    </>
  )
}
