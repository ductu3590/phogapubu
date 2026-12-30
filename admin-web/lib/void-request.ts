// Xin huỷ món (mig 165): nhân viên xin, thu ngân duyệt ở POS. Dùng chung cho màn nhân viên và POS.
import type { OpenTableSession, SessionOrderItem, SessionOrderRow } from '@/lib/actions/table-session'

/** `void_request` của món trong list_open_table_sessions: yêu cầu mới nhất còn đáng hiện. */
export type VoidRequest = {
  id: string
  quantity: number
  reason: string
  status: 'pending' | 'rejected'
  requested_at: string
  requested_by_name: string | null
}

export function pendingVoid(item: Pick<SessionOrderItem, 'void_request'>): VoidRequest | null {
  return item.void_request?.status === 'pending' ? item.void_request : null
}

/** Phần đã huỷ của một dòng còn lại trên bill: tổng các lần giảm số lượng, kể cả thu ngân tự giảm. */
export function cutQuantity(item: Pick<SessionOrderItem, 'qty_changes'>): number {
  return (item.qty_changes ?? []).reduce((n, c) => n + Math.max(0, c.old_quantity - c.new_quantity), 0)
}

/** Chỉ để ẩn / hiện nút; request_item_void kiểm lại ở server. */
export function canRequestVoid(order: SessionOrderRow, item: SessionOrderItem): boolean {
  return !order.payment_received_at
    && order.status !== 'cancelled'
    && !order.needs_pos_confirmation
    && !item.void_type
    && !item.served_at // đã mang ra bàn thì không xin huỷ nữa; bỏ xác nhận thì xin lại được
    && !pendingVoid(item)
}

export function pendingVoidCount(sessions: OpenTableSession[]): number {
  return sessions.reduce(
    (total, s) => total + s.orders.reduce((n, o) => n + o.items.filter((i) => pendingVoid(i)).length, 0),
    0,
  )
}
