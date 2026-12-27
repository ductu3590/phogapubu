// Gộp món trùng trong hoá đơn POS. Chỉ là cách HIỂN THỊ: mọi thao tác (bỏ / tặng / sửa số lượng) vẫn đi vào đúng
// lượt gọi (order_item id) nằm trong `lots`; tổng bill vẫn lấy của server.
import type { OpenTableSession, SessionOrderItem, SessionOrderRow } from '@/lib/actions/table-session'
import { normalizeTableSearch } from '@/lib/pos-floor-grid'

export type BillLot = { item: SessionOrderItem; order: SessionOrderRow; session: OpenTableSession }
export type BillLine = { key: string; sessionId: string; name: string; toppings: string[]; quantity: number; amount: number; lots: BillLot[] }

export function lineAmount(item: SessionOrderItem): number {
  return item.void_type ? 0 : (item.price + (item.toppings ?? []).reduce((n, t) => n + t.price, 0)) * item.quantity
}

/** Hết mâm này (theo thứ tự xuất hiện trong `rows`) rồi tới mâm sau; trong mâm theo lần gọi đầu tiên. */
export function groupBillLines(rows: { s: OpenTableSession; o: SessionOrderRow }[]): BillLine[] {
  const sessionIds = [...new Set(rows.map((r) => r.s.session_id))]
  const ordered = [...rows].sort((a, b) =>
    sessionIds.indexOf(a.s.session_id) - sessionIds.indexOf(b.s.session_id) || a.o.created_at.localeCompare(b.o.created_at))
  const lines = new Map<string, BillLine>()
  for (const { s, o } of ordered) {
    for (const item of o.items) {
      const toppings = (item.toppings ?? []).map((t) => [t.name, t.price] as const).sort((a, b) => a[0].localeCompare(b[0]))
      // Món đã bỏ / đã tặng luôn đứng riêng. Khoá không phụ thuộc lượt gọi nên dòng đang mở vẫn mở sau khi tải lại.
      const key = item.void_type ? item.id : JSON.stringify([s.session_id, item.name, item.price, toppings])
      let line = lines.get(key)
      if (!line) {
        line = { key, sessionId: s.session_id, name: item.name, toppings: toppings.map(([n]) => n), quantity: 0, amount: 0, lots: [] }
        lines.set(key, line)
      }
      line.quantity += item.quantity
      line.amount += lineAmount(item)
      line.lots.push({ item, order: o, session: s })
    }
  }
  return [...lines.values()]
}

/** Tìm theo tên món, không cần dấu. */
export function filterBillLines(lines: BillLine[], query: string): BillLine[] {
  const q = normalizeTableSearch(query)
  return q === '' ? lines : lines.filter((l) => normalizeTableSearch(l.name).includes(q))
}
