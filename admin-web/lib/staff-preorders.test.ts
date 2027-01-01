import { describe, expect, it } from 'vitest'
import { arrivalCountdown, gatherDishes, parseStaffPreorders } from './staff-preorders'

const item = (name: string, quantity: number, over = {}) => ({ name, quantity, note: null, toppings: [], ...over })
const row = (over: Record<string, unknown>) => ({
  reservation_id: 'r', customer_name: 'Anh Minh', party_size: 12, arrival_at: '2027-01-01T11:30:00Z', note: null, order_note: null,
  table_numbers: ['T10', 'T6'], kitchen: 'sent', items: [], ...over,
})

describe('món khách đặt trước cho nhân viên', () => {
  it('đọc dữ liệu: bàn xếp theo số, hai ghi chú giống nhau chỉ hiện một', () => {
    const [r] = parseStaffPreorders([row({ note: 'có 3 trẻ em', order_note: ' có 3 trẻ em ' })])
    expect(r.tableNumbers).toEqual(['T6', 'T10'])
    expect(r.notes).toEqual(['có 3 trẻ em'])
    expect(parseStaffPreorders(null)).toEqual([])
  })

  it('gom món: cộng mọi bàn, nhiều nhất trước, ghi rõ giờ + bàn + ghi chú', () => {
    const rows = parseStaffPreorders([
      row({ items: [item('Gà đồi nướng', 2), item('Nem chua rán', 3)] }),
      row({ arrival_at: '2027-01-01T12:00:00Z', table_numbers: [], items: [item('Gà đồi nướng', 2, { note: 'ít cay', toppings: ['Thêm muối'] })] }),
      row({ kitchen: null }),
    ])
    expect(gatherDishes(rows)).toEqual([
      { name: 'Gà đồi nướng', quantity: 4, parts: ['18:30 T6, T10: 2', '19:00 Chưa xếp bàn: 2 (Thêm muối, ít cay)'] },
      { name: 'Nem chua rán', quantity: 3, parts: ['18:30 T6, T10: 3'] },
    ])
  })

  it.each([
    [-20, 'Trễ 20 phút', 'late'], [0, 'Đến giờ', 'soon'], [25, 'Còn 25 phút', 'soon'], [85, 'Còn 85 phút', 'later'],
    [125, 'Còn 2 giờ 5 phút', 'later'], [180, 'Còn 3 giờ', 'later'],
  ])('%i phút → %s', (minutes, label, state) => {
    const now = Date.parse('2027-01-01T10:00:00Z')
    expect(arrivalCountdown(new Date(now + minutes * 60_000).toISOString(), now)).toEqual({ label, state })
  })
})
