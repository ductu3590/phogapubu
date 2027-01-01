'use client'

import { Fragment, useEffect } from 'react'
import type { SessionsBill } from '@/lib/actions/table-session'
import { parseBillTemplate, type BillTemplate } from '@/lib/bill-template'
import { useAutoPrint } from '@/lib/print/use-auto-print'
import type { BillQr } from '@/lib/bill-qr'
import { BillBlockView, blockHasContent, PaidStamp, type BillBlockContext } from './bill-blocks'

export { QR_PRINT_MM } from './bill-blocks'

/** Lỗi in khi giảm giá lớn hơn tiền hàng (của một mâm hoặc cả bill) — tổng in ra sẽ thấp hơn thật hoặc âm. */
export const LOI_GIAM_GIA_IN = 'Giảm giá lớn hơn tiền hàng — sửa lại giảm giá ở POS'

export function billDiscountError(bill: SessionsBill): string | null {
  const tongTienHang = bill.sessions.reduce((n, ss) => n + ss.subtotal, 0)
  const giam = bill.grand_discount ?? bill.sessions.reduce((n, ss) => n + (ss.discount ?? 0), 0)
  const sai =
    bill.sessions.some((ss) => (ss.discount ?? 0) > ss.subtotal) || giam > tongTienHang || bill.grand_total < 0
  return sai ? LOI_GIAM_GIA_IN : null
}

/** "10%" chỉ khi MỌI mâm trong bill đều giảm cùng một mức %; trộn (mâm % với mâm VNĐ / không giảm) → rỗng. */
export function billDiscountLabel(bill: SessionsBill): string {
  if (bill.sessions.length === 0) return ''
  const nhan = bill.sessions.map((ss) => ((ss.discount ?? 0) > 0 ? ss.discount_label ?? '' : ''))
  return nhan[0] !== '' && nhan.every((n) => n === nhan[0]) ? nhan[0] : ''
}

// autoPrint=false: phần mềm in ở quầy tự in (không cần nút In lại, không gọi window.print() từ trang).
export default function PrintBill({
  bill,
  testMode = false,
  autoPrint = true,
  qr = null,
  template,
}: {
  bill: SessionsBill
  /** VietQR của bill CHƯA thu (số tiền = phần còn phải thu). Bill đã thu / phiếu in thử: không có. */
  qr?: BillQr | null
  testMode?: boolean
  autoPrint?: boolean
  /** Mẫu của quán; không truyền = mẫu gốc. Làm sạch lại ngay tại đây nên mẫu hỏng vẫn in đủ món, đủ tiền. */
  template?: BillTemplate
}) {
  // Chặn ở MỌI đường in (POS, /staff/tables, Báo cáo): giảm giá sai thì báo lỗi, không in phiếu, không tự in.
  const loiGiam = billDiscountError(bill)
  useAutoPrint(!loiGiam && autoPrint)
  useEffect(() => {
    // Trang in thường nạp trong iframe ẩn (printInPlace) → người bấm không thấy trang lỗi; báo bằng hộp thoại.
    if (loiGiam && window.parent !== window) window.alert(loiGiam)
  }, [loiGiam])

  if (loiGiam) {
    return (
      <div role="alert" style={{ padding: 16, textAlign: 'center', fontFamily: 'system-ui, sans-serif' }}>
        <p style={{ fontSize: 16, fontWeight: 700, color: '#b91c1c' }}>Không in được hoá đơn</p>
        <p style={{ marginTop: 6, fontSize: 14 }}>{loiGiam}</p>
      </div>
    )
  }

  const nhieuMam = bill.sessions.length > 1
  // Món đã bỏ không in cho khách, kẻo nhầm là vẫn tính (anh Tú 2026-12-28); số món / tổng tiền vốn không tính nó.
  // Món tặng vẫn in 0đ. Dòng "Điều chỉnh số lượng" của món không còn trên bill cũng bỏ (tên dòng = tên món + " + topping").
  const phien = bill.sessions.map((ss) => {
    const items = ss.items.filter((it) => it.void_type !== 'cancelled')
    return { ...ss, items, qty_changes: ss.qty_changes?.filter((c) => items.some((it) => it.name === c.name || it.name.startsWith(`${c.name} + `))) }
  })
  // Dòng Bỏ/Tặng (0đ) không tính vào số món khách phải trả.
  const soMon = bill.sessions.reduce((n, ss) => n + ss.items.filter((it) => !it.void_type && !it.is_gift).reduce((m, it) => m + it.quantity, 0), 0)

  // Giảm giá bill (mig 108). Server cũ không trả trường → coi như 0 và in như trước.
  const giamGia = bill.grand_discount ?? bill.sessions.reduce((n, ss) => n + (ss.discount ?? 0), 0)
  // grand_total đã là tiền SAU giảm → tiền hàng = grand_total + giảm giá (đúng phép tính ở get_sessions_bill).
  const tienHang = bill.grand_total + giamGia
  // Nhãn "(10%)" chỉ khi MỌI mâm giảm cùng một mức %; còn lại in "Giảm giá" trơn.
  const nhanGiam = billDiscountLabel(bill)

  const mau = parseBillTemplate(template)
  const ctx: BillBlockContext = { bill, template: mau, qr, testMode, data: { sessions: phien, nhieuMam, soMon, giamGia, tienHang, nhanGiam } }
  // Lọc khối rỗng TRƯỚC khi vẽ: vạch ngang phụ thuộc khối nào thật sự đứng đầu tờ.
  const khoi = mau.blocks.filter((b) => blockHasContent(b, ctx))
  // Dấu đã thu nằm ngay dưới chữ HOÁ ĐƠN; quán tắt tiêu đề thì nằm trên cụm món.
  const coTieuDe = khoi.some((b) => b.id === 'title')

  return (
    <>
      {/* Khổ 80mm: vùng in rộng ~72mm. Đặt @page để không dính lề mặc định của trình duyệt. */}
      <style>{`
        @page { size: 80mm auto; margin: 3mm; }
        @media print {
          ${autoPrint ? '.no-print { display: none !important; }' : ''}
          html, body { background: #fff; }
        }
        .bill { width: 72mm; margin: 0 auto; color: #000;
                font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
                font-size: 12px; line-height: 1.35; overflow-wrap: anywhere; }
        .bill hr { border: none; border-top: 1px dashed #000; margin: 6px 0; }
        .qr { text-align: center; break-inside: avoid; margin-top: 6px; }
        .qr svg { display: block; margin: 4px auto; }
        .row { display: flex; justify-content: space-between; gap: 6px; }
        .row .name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
        .row .num { flex-shrink: 0; text-align: right; }
        .diachi { overflow-wrap: anywhere; }
        .mevo { text-align: center; font-size: 11px; line-height: 1.3; }
      `}</style>

      {autoPrint && (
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
          }}
        >
          {testMode ? 'In thử lại' : 'In lại'}
        </button>
        <p style={{ marginTop: 8, fontSize: 12, color: '#666' }}>
          Chọn máy in bill 80mm trong hộp thoại in.
        </p>
      </div>
      )}

      <div className="bill">
        {khoi.map((b, i) => (
          <Fragment key={b.id}>
            {!coTieuDe && b.id === 'core' && <PaidStamp bill={bill} testMode={testMode} />}
            <BillBlockView block={b} first={i === 0} ctx={ctx} />
            {b.id === 'title' && <PaidStamp bill={bill} testMode={testMode} />}
          </Fragment>
        ))}

        <hr />
        {/* Quảng bá MEVO, luôn ở cuối, không thuộc mẫu: dòng giới thiệu + website (không in logo — anh Tú bỏ 2026-10-12). */}
        <div className="mevo">
          <div style={{ fontWeight: 700 }}>MEVO · Menu Evolution</div>
          <div>Quét QR gọi món, thanh toán nhanh ngay trên Zalo — giải pháp cho quán ăn Việt.</div>
          <div style={{ fontWeight: 700, marginTop: 2 }}>mevo.vn</div>
        </div>
        <div style={{ height: 24 }} />
      </div>
    </>
  )
}
