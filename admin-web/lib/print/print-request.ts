// Yêu cầu in: MỘT kiểu dùng chung cho chế độ trình duyệt (iframe ẩn) và chế độ phần mềm in (hàng đợi).
export type PrintRequest = (
  // slip 'kitchen': chỉ in phiếu bếp (không phiếu bàn).
  | { kind: 'order'; orderId: string; slip?: 'kitchen' }
  | { kind: 'preorder_job'; jobId: string }
  // Phiếu huỷ món (mig 167): changeId null = bỏ cả dòng, có = lần giảm số lượng.
  | { kind: 'void_slip'; orderItemId: string; changeId: string | null }
  // paid: tờ in ngay khi thu tiền. Chỉ để không bị coi là bấm đúp của tờ tạm tính vừa in; server tự đọc bill đã thu hay chưa.
  | { kind: 'bill'; sessionIds: string[]; paid?: true }
  | { kind: 'day_report'; date: string }
  | { kind: 'shift_report'; shiftId: string }
  // Bảng kê công nợ một khách (mig 123). Chỉ in bằng trình duyệt (không có trong AGENT_KINDS).
  | { kind: 'debt_statement'; customerId: string }
) & { reprint?: boolean }

/** URL trang in ở chế độ trình duyệt — giữ nguyên các URL mà POS/staff/báo cáo đang dùng. */
export function browserPrintUrl(req: PrintRequest): string {
  switch (req.kind) {
    case 'order':
      return `/print/order?id=${encodeURIComponent(req.orderId)}${req.slip === 'kitchen' ? '&slip=kitchen' : ''}${req.reprint ? '&reprint=1' : ''}`
    case 'preorder_job':
      return `/print/order?job=${encodeURIComponent(req.jobId)}${req.reprint ? '&reprint=1' : ''}`
    case 'void_slip':
      return `/print/void?item=${encodeURIComponent(req.orderItemId)}${req.changeId ? `&change=${encodeURIComponent(req.changeId)}` : ''}${req.reprint ? '&reprint=1' : ''}`
    case 'bill':
      return `/print/bill?ids=${req.sessionIds.map(encodeURIComponent).join(',')}`
    case 'day_report':
      return `/print/day-report?date=${encodeURIComponent(req.date)}`
    case 'shift_report':
      return `/print/shift-report?id=${encodeURIComponent(req.shiftId)}`
    case 'debt_statement':
      return `/print/debt-statement?customer=${encodeURIComponent(req.customerId)}`
  }
}

/** Loại phiếu phần mềm in xử lý được. */
export const AGENT_KINDS: ReadonlySet<PrintRequest['kind']> = new Set<PrintRequest['kind']>([
  'order',
  'preorder_job',
  'void_slip',
  'bill',
  'day_report',
  'shift_report',
])

/** Câu server trả khi quán không ở chế độ phần mềm in; client so sánh bằng hằng số này, không chép chuỗi. */
export const PRINT_AGENT_MODE_OFF_ERROR = 'Quán chưa bật phần mềm in'
