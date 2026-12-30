// Xác nhận món đã ra (mig 172): nhân viên bấm trên từng dòng món ở màn Bàn. Chỉ để theo dõi, không đụng tiền.
import type { OpenTableSession, SessionOrderItem, SessionOrderRow } from '@/lib/actions/table-session'

type Item = Pick<SessionOrderItem, 'served_at' | 'void_type'>
type Order = Pick<SessionOrderRow, 'status' | 'needs_pos_confirmation'>

/** Món phải mang ra bàn: đơn đã được duyệt, món chưa huỷ (món tặng vẫn phải ra). Thiếu trường = DB chưa có mig 172. */
export function canServe(order: Order, item: Item): boolean {
  return item.served_at !== undefined
    && order.status !== 'cancelled'
    && !order.needs_pos_confirmation
    && item.void_type !== 'cancelled'
}

/** Số dòng món đã ra / phải ra của một bàn. */
export function servedProgress(session: Pick<OpenTableSession, 'orders'>): { served: number; total: number } {
  const items = session.orders.flatMap((o) => o.items.filter((i) => canServe(o, i)))
  return { served: items.filter((i) => i.served_at).length, total: items.length }
}
