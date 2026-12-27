import { describe, expect, it } from 'vitest'
import type { OpenTableSession, SessionOrderItem, SessionOrderRow } from '@/lib/actions/table-session'
import { filterBillLines, groupBillLines, lineAmount } from './bill-lines'

const item = (id: string, over: Partial<SessionOrderItem> = {}): SessionOrderItem => ({
  id, name: 'Bia hơi', quantity: 1, price: 15_000, toppings: [], void_type: null, void_reason: null, voided_at: null, is_gift: false, ...over,
})
const order = (id: string, at: string, items: SessionOrderItem[]) =>
  ({ id, status: 'confirmed', created_at: `2026-12-27T${at}:00Z`, items }) as SessionOrderRow
const s1 = { session_id: 's1' } as OpenTableSession
const s2 = { session_id: 's2' } as OpenTableSession
const rows = (...orders: SessionOrderRow[]) => orders.map((o) => ({ s: s1, o }))
const bia = (lot3: Partial<SessionOrderItem> = {}) => rows(
  order('o1', '11:00', [item('a', { quantity: 2 })]),
  order('o3', '12:20', [item('c', { quantity: 3, ...lot3 })]),
)

describe('groupBillLines', () => {
  it('cùng món hai lượt → một dòng, lô theo đúng thứ tự gọi (kể cả khi đầu vào lộn xộn)', () => {
    const [line, ...rest] = groupBillLines([...bia()].reverse())
    expect(rest).toEqual([])
    expect(line).toMatchObject({ sessionId: 's1', name: 'Bia hơi', toppings: [], quantity: 5, amount: 75_000 })
    expect(line.lots.map((l) => [l.order.id, l.item.id])).toEqual([['o1', 'a'], ['o3', 'c']])
  })

  it('khác giá hoặc khác topping → dòng riêng; cùng topping khác thứ tự → một dòng', () => {
    const da = { id: 't1', name: 'Đá', price: 0 }
    const chanh = { id: 't2', name: 'Chanh', price: 2000 }
    expect(groupBillLines(rows(order('o1', '11:00', [item('a'), item('b', { price: 20_000 }), item('c', { toppings: [da] })])))).toHaveLength(3)
    const lines = groupBillLines(rows(order('o1', '11:00', [item('a', { toppings: [da, chanh] })]), order('o2', '11:30', [item('b', { toppings: [chanh, da] })])))
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ quantity: 2, amount: 34_000 })
  })

  it('món đã bỏ / đã tặng → mỗi món một dòng, 0đ', () => {
    const lines = groupBillLines(rows(order('o1', '11:00', [
      item('a', { void_type: 'cancelled' }), item('b', { void_type: 'cancelled' }), item('c', { void_type: 'gift' }), item('d', { void_type: 'gift' }),
    ])))
    expect(lines.map((l) => l.amount)).toEqual([0, 0, 0, 0])
  })

  it('bỏ lượt sau → dòng gộp còn lượt trước, giữ nguyên key; lượt bị bỏ đứng riêng', () => {
    const before = groupBillLines(bia())[0]
    const lines = groupBillLines(bia({ void_type: 'cancelled' }))
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatchObject({ key: before.key, quantity: 2, amount: 30_000 })
    expect(lines[1]).toMatchObject({ quantity: 3, amount: 0 })
  })

  it('hai mâm cùng món → hai dòng, hết mâm trước rồi tới mâm sau', () => {
    const lines = groupBillLines([
      { s: s1, o: order('o1', '12:00', [item('a')]) },
      { s: s1, o: order('o3', '13:00', [item('c', { name: 'Lạc rang' })]) },
      { s: s2, o: order('o2', '11:00', [item('b')]) },
    ])
    expect(lines.map((l) => [l.sessionId, l.name])).toEqual([['s1', 'Bia hơi'], ['s1', 'Lạc rang'], ['s2', 'Bia hơi']])
    expect(new Set(lines.map((l) => l.key)).size).toBe(3)
  })

  it('thứ tự theo lần gọi đầu; tổng tiền các dòng = tổng lineAmount mọi món', () => {
    const input = rows(
      order('o2', '12:00', [item('c'), item('d', { name: 'Gà nướng', price: 200_000 })]),
      order('o1', '11:00', [item('a', { name: 'Lạc rang' }), item('b', { quantity: 4 }), item('e', { void_type: 'gift' })]),
    )
    const lines = groupBillLines(input)
    expect(lines.map((l) => [l.name, l.amount])).toEqual([['Lạc rang', 15_000], ['Bia hơi', 75_000], ['Bia hơi', 0], ['Gà nướng', 200_000]])
    const all = input.flatMap(({ o }) => o.items).reduce((n, it) => n + lineAmount(it), 0)
    expect(lines.reduce((n, l) => n + l.amount, 0)).toBe(all)
  })
})

describe('filterBillLines', () => {
  const lines = groupBillLines(rows(order('o1', '11:00', [item('a', { name: 'Gà nướng' }), item('b', { name: 'Trà đá' })])))
  it('tìm không dấu, đ = d', () => {
    expect(filterBillLines(lines, 'ga').map((l) => l.name)).toEqual(['Gà nướng'])
    expect(filterBillLines(lines, 'da').map((l) => l.name)).toEqual(['Trà đá'])
  })
  it('chỉ có khoảng trắng → trả đủ', () => expect(filterBillLines(lines, '   ')).toEqual(lines))
})
