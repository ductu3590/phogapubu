import type { OrderRejectReason } from '@/lib/actions/pos-order'

/** Lý do từ chối đơn trên POS — MỘT nguồn chữ cho hộp chọn lý do, tab Lịch sử và Mini App. */
export const REJECT_REASONS: { code: OrderRejectReason; label: string }[] = [
  { code: 'out_of_stock', label: 'Hết đồ' },
  { code: 'kitchen_overloaded', label: 'Bếp quá tải' },
  { code: 'duplicate', label: 'Đơn trùng' },
  { code: 'customer_requested', label: 'Khách yêu cầu huỷ' },
  { code: 'other', label: 'Lý do khác' },
]

export function rejectReasonLabel(code: string | null | undefined, note: string | null | undefined): string | null {
  if (!code) return null
  if (code === 'other') return note?.trim() || 'Lý do khác'
  return REJECT_REASONS.find((r) => r.code === code)?.label ?? 'Lý do khác'
}

/** Lý do bấm sẵn khi bỏ / tặng món (lưu để xem báo cáo, không in lên bill khách). */
export const VOID_REASONS: readonly string[] = ['Hết đồ', 'Khách đổi ý', 'Khách gọi nhầm', 'Nhân viên bấm nhầm', 'Lâu quá, khách không đợi']
export const GIFT_REASONS: readonly string[] = ['Khách quen', 'Món ra chậm', 'Món lỗi', 'Sinh nhật']
export const OTHER_REASON = 'Lý do khác'

/** Lý do sẽ lưu: nút đã bấm, hoặc chữ tự gõ khi chọn "Lý do khác". null = chưa đủ để gửi. */
export function resolveReason(choice: string | null, note: string): string | null {
  if (choice === OTHER_REASON) return note.trim() || null
  return choice
}

export type BillEditResult = { ok: true } | { ok: false; error: string }
export const BILL_EDIT_CONNECTION_ERROR = 'Lỗi kết nối. Kiểm tra lại bill trước khi thao tác tiếp.'

/** Gửi lệnh sửa bill (bỏ / tặng món, số lượng, giảm giá) và quy mọi kết cục về BillEditResult để hộp tự hiện lỗi.
 *  Server đã lưu mà tải lại bill hỏng thì VẪN là đã lưu. */
export async function saveBillEdit(send: () => Promise<BillEditResult>, reload?: () => Promise<unknown>): Promise<BillEditResult> {
  try {
    const res = await send()
    if (!res.ok) return { ok: false, error: res.error }
  } catch (e) {
    console.error(e)
    return { ok: false, error: BILL_EDIT_CONNECTION_ERROR }
  }
  try {
    await reload?.()
  } catch (e) {
    console.error(e)
  }
  return { ok: true }
}

type OrderLike = { id: string; created_at: string; status: string }
type SessionLike = { session_id: string; orders: OrderLike[]; rejected_orders?: OrderLike[] }

/** Tab Lịch sử = MỌI lượt gọi của bàn, kể cả lượt bị từ chối (mig 089), mới nhất trên cùng.
 *  Tab Hoá đơn KHÔNG dùng hàm này — lượt bị từ chối không có tiền. */
export function billHistory<S extends SessionLike>(list: S[]): { s: S; o: S['orders'][number]; rejected: boolean }[] {
  type O = S['orders'][number]
  const rows: { s: S; o: O; rejected: boolean }[] = []
  for (const s of list) {
    for (const o of s.orders as O[]) rows.push({ s, o, rejected: false })
    for (const o of (s.rejected_orders ?? []) as O[]) rows.push({ s, o, rejected: true })
  }
  return rows.sort((a, b) => b.o.created_at.localeCompare(a.o.created_at))
}
