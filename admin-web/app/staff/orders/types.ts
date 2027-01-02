// Kiểu + map dùng chung giữa loader (server) và client realtime của /staff/orders.

export type StaffOrder = {
  id: string
  tableNumber: string
  /** Giờ hẹn của khách đặt chưa đến (món đặt trước, chưa có phiên bàn); null = đơn thường. */
  arrivalAt: string | null
  status: string
  paymentMethod: string
  paymentReceivedAt: string | null
  zalopayTransId: string | null
  totalAmount: number
  createdAt: string
  orderSource: string
  sessionId: string | null
  items: { id: string; name: string; quantity: number }[]
}

// Cột cần select cho một đơn (dùng cả ở loader lẫn khi fetch lại 1 đơn trong client).
export const STAFF_ORDER_SELECT =
  'id, status, payment_method, payment_received_at, zalopay_trans_id, total_amount, created_at, order_source, session_id, tables(table_number), reservations(arrival_at, reservation_tables(released_at, tables(table_number))), order_items(id, item_name, quantity)'

type BookingRow = { arrival_at: string; reservation_tables: { released_at: string | null; tables: { table_number: string } | null }[] | null }

/** Món khách đặt trước chưa gắn bàn cho tới khi khách đến: lấy các bàn đang giữ cho khách đó. */
function bookedTables(booking: BookingRow): string {
  const names = (booking.reservation_tables ?? []).filter((t) => t.released_at === null && t.tables).map((t) => t.tables!.table_number)
  return names.sort((a, b) => a.localeCompare(b, 'vi', { numeric: true })).join(', ') || 'Chưa xếp bàn'
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapStaffOrderRow(row: any): StaffOrder {
  const own = (row.tables as { table_number: string } | null)?.table_number
  const booking = row.session_id ? null : (row.reservations as BookingRow | null)
  return {
    id: row.id,
    tableNumber: own ?? (booking ? bookedTables(booking) : 'Không có bàn'),
    arrivalAt: booking?.arrival_at ?? null,
    status: row.status,
    paymentMethod: row.payment_method,
    paymentReceivedAt: row.payment_received_at ?? null,
    zalopayTransId: row.zalopay_trans_id ?? null,
    totalAmount: row.total_amount,
    createdAt: row.created_at,
    orderSource: row.order_source ?? 'customer_zalo',
    sessionId: row.session_id ?? null,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    items: (row.order_items ?? []).map((it: any) => ({ id: it.id, name: it.item_name, quantity: it.quantity })),
  }
}

export const ACTIVE_STATUSES = ['pending', 'confirmed', 'cooking', 'ready']

/** Thay các đơn thuộc phiên / id vừa hỏi bằng bản vừa đọc; đơn không còn trả về là đã xong hoặc huỷ. Mới nhất ở trên. */
export function mergeStaffOrders(
  current: StaffOrder[], asked: { sessionIds: string[]; orderIds: string[] }, rows: StaffOrder[],
): StaffOrder[] {
  const fresh = new Set(rows.map((o) => o.id))
  const gone = (o: StaffOrder) => fresh.has(o.id) || asked.orderIds.includes(o.id) || (o.sessionId !== null && asked.sessionIds.includes(o.sessionId))
  return [...current.filter((o) => !gone(o)), ...rows].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
}
