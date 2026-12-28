// Trạng thái một ô bàn trên sơ đồ POS (/admin/pos) và trên màn chọn bàn của nhân viên
// (/staff/order). Hai màn PHẢI đọc cùng một hàm, nếu mỗi màn tự suy thì thu ngân và nhân viên
// nhìn hai màu khác nhau về cùng một cái bàn.
//
// Quy ước màu (chốt 2026-10-02, THAY quy ước đỏ-có-khách / xanh-trống của 2026-09-04):
//   serving (xanh lá)   = đang có khách: đã gọi món và chưa thu xong, HOẶC chưa gọi món nhưng đã có khách: khách đặt
//                         trước đã đến, hay tên khách gõ tay trên bàn (anh Tú 2026-12-28).
//   pending (vàng)      = có đơn thu ngân chưa bấm Xác nhận — việc phải làm NGAY, thắng mọi trạng thái khác.
//   late    (đỏ)        = phiên quá hạn (tự đóng sau thời gian chờ) mà còn tiền chưa thu.
//   booked  (xanh dương)= bàn trống nhưng đã giữ cho khách đặt trước sắp đến.
//   free    (xám)       = bàn trống, HOẶC mâm mở tay / đã ghép nhưng chưa ai gọi món và chưa có tên khách.
// Bảng nhãn + màu nằm ở components/ui/status.ts (TABLE_STATE). Màu luôn đi kèm chữ.
// Cố tình KHÔNG dùng màu để báo "món chưa nấu xong": Bảo Lương không có màn hình bếp nên
// không ai cập nhật trạng thái đó — màu sẽ đứng im và nói dối.

import type { TableVisualState } from '@/components/ui/status'
import { sessionGuest, type SessionGuestFields } from '@/lib/session-guest'

export type TableDot = 'free' | 'busy'

/** Chỉ đúng các field mà hàm dưới thật sự đọc → OpenTableSession truyền thẳng vào được. */
export type SessionStatusLike = SessionGuestFields & {
  status: string
  orders: { status: string; order_source?: string; needs_pos_confirmation?: boolean }[]
}

/**
 * Đơn thu ngân còn phải bấm Duyệt. Server (mig 128) tính cờ `needs_pos_confirmation` theo chính sách xuống bếp của
 * kênh đơn: đơn "tự vào bếp" vẫn nằm ở status 'pending' trong DB nhưng KHÔNG chờ duyệt. Thiếu cờ (RPC cũ) → luật cũ:
 * 'pending' trừ món ghi tay ('pos', đã phục vụ) và món đặt trước (luồng duyệt riêng).
 */
export function isReviewableOrder(order: { status: string; order_source?: string; needs_pos_confirmation?: boolean }): boolean {
  if (typeof order.needs_pos_confirmation === 'boolean') return order.needs_pos_confirmation
  return order.status === 'pending' && order.order_source !== 'pos' && order.order_source !== 'reservation_preorder'
}

export function tableDot(session: SessionStatusLike | undefined): TableDot {
  if (!session || session.status !== 'open') return 'free'
  return session.orders.length > 0 || sessionGuest(session) ? 'busy' : 'free'
}

/**
 * Số đơn thu ngân chưa bấm Xác nhận. Đây là thứ làm ô bàn nhấp nháy và gọi chuông.
 * 'pending' = chưa xác nhận; pos_confirm_order đẩy sang 'confirmed' (mig 045).
 */
export function pendingCount(session: SessionStatusLike | undefined): number {
  if (!session || session.status !== 'open') return 0
  // Món ghi tay ở POS ('pos') là thu ngân tự thêm = đã duyệt sẵn; món đặt trước có luồng duyệt riêng.
  // Đếm chúng thì bàn hiện "Chờ duyệt" mà không có nút duyệt nào (anh Tú báo 2026-10-03).
  return session.orders.filter(isReviewableOrder).length
}

/**
 * Trạng thái hiển thị của một ô bàn — MỘT nguồn cho màu + nhãn ở mọi màn.
 * `needs_review` là cờ server (phiên đã quá hạn, còn tiền chưa thu); `prearrivalReserved` là bàn
 * đang được giữ cho booking trong khung trước giờ đến.
 */
export function tableVisualState(
  session: (SessionStatusLike & { needs_review?: boolean }) | undefined,
  options: { prearrivalReserved?: boolean } = {},
): TableVisualState {
  if (session?.needs_review) return 'late'
  if (pendingCount(session) > 0) return 'pending'
  if (tableDot(session) === 'busy') return 'serving'
  if (options.prearrivalReserved) return 'booked'
  return 'free'
}
