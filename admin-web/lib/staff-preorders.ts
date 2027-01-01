// Khách đặt hôm nay + món đã đặt trước, cho màn nhân viên (mig 174). Hàm thuần, có test.

/** sent = đã in phiếu bản món hiện tại; changed = in rồi mới sửa món; waiting = chưa in; null = khách chưa chọn món. */
export type PreorderKitchen = 'sent' | 'changed' | 'waiting' | null

export type StaffPreorderItem = { name: string; quantity: number; note: string | null; toppings: string[] }

export type StaffPreorder = {
  reservationId: string
  customerName: string
  partySize: number
  arrivalAt: string
  tableNumbers: string[]
  notes: string[]
  kitchen: PreorderKitchen
  items: StaffPreorderItem[]
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const list = (v: unknown) => (Array.isArray(v) ? v : [])

export function parseStaffPreorders(data: unknown): StaffPreorder[] {
  return (list(data) as Record<string, unknown>[]).map((r) => ({
    reservationId: String(r.reservation_id),
    customerName: text(r.customer_name) ?? 'Khách',
    partySize: Number(r.party_size ?? 0),
    arrivalAt: String(r.arrival_at),
    tableNumbers: list(r.table_numbers).map(String).sort((a, b) => a.localeCompare(b, 'vi', { numeric: true })),
    notes: [...new Set([text(r.note), text(r.order_note)].filter((n): n is string => n !== null))],
    kitchen: r.kitchen === 'sent' || r.kitchen === 'changed' || r.kitchen === 'waiting' ? r.kitchen : null,
    items: (list(r.items) as Record<string, unknown>[]).map((i) => ({
      name: String(i.name ?? ''),
      quantity: Number(i.quantity ?? 0),
      note: text(i.note),
      toppings: list(i.toppings).map(String),
    })),
  }))
}

export const KITCHEN_LABEL: Record<'sent' | 'changed' | 'waiting', string> = {
  sent: 'đã báo bếp',
  changed: 'vừa sửa món, chưa báo lại bếp',
  waiting: 'chưa báo bếp',
}

export const arrivalTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })

export const tablesLabel = (r: StaffPreorder) => (r.tableNumbers.length ? r.tableNumbers.join(', ') : 'Chưa xếp bàn')

/** Nhãn ngắn khi gom món: bàn, chưa xếp bàn thì tên khách. */
export const placeLabel = (r: StaffPreorder) => (r.tableNumbers.length ? r.tableNumbers.join(', ') : r.customerName)

/** "Còn 25 phút" / "Còn 2 giờ 5 phút" / "Đến giờ" / "Trễ 20 phút". soon = trong 30 phút tới. */
export function arrivalCountdown(arrivalAt: string, now: number): { label: string; state: 'late' | 'soon' | 'later' } {
  const minutes = Math.round((new Date(arrivalAt).getTime() - now) / 60_000)
  const n = Math.abs(minutes)
  const span = n < 120 ? `${n} phút` : `${Math.floor(n / 60)} giờ${n % 60 ? ` ${n % 60} phút` : ''}`
  if (minutes === 0) return { label: 'Đến giờ', state: 'soon' }
  if (minutes < 0) return { label: `Trễ ${span}`, state: 'late' }
  return { label: `Còn ${span}`, state: minutes <= 30 ? 'soon' : 'later' }
}

/** Phần thêm của một dòng món: topping rồi ghi chú. */
export const itemExtras = (i: StaffPreorderItem) => [...i.toppings, ...(i.note ? [i.note] : [])].join(', ')

export type PreorderDish = { name: string; quantity: number; parts: string[] }

/** Cộng món của mọi bàn để chuẩn bị nước chấm, đồ kèm một lượt. Nhiều nhất trước. */
export function gatherDishes(rows: StaffPreorder[]): PreorderDish[] {
  const dishes = new Map<string, PreorderDish>()
  for (const r of rows) {
    for (const i of r.items) {
      const dish = dishes.get(i.name) ?? { name: i.name, quantity: 0, parts: [] }
      const extras = itemExtras(i)
      dish.quantity += i.quantity
      dish.parts.push(`${arrivalTime(r.arrivalAt)} ${placeLabel(r)}: ${i.quantity}${extras ? ` (${extras})` : ''}`)
      dishes.set(i.name, dish)
    }
  }
  return [...dishes.values()].sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name, 'vi'))
}
