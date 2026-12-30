import { describe, expect, it } from 'vitest'
import type { OpenTableSession } from '@/lib/actions/table-session'
import { carerLabel, isMyTable, otherCarers, rankTables, shortName } from './my-tables'

const ME = 'Trần Thị Hoa'
const HOAN = 'Nguyễn Văn Hoàn'
const order = (by: string | null, items: object[] = [{}], source = 'staff', status = 'confirmed') =>
  ({ created_by_name: by, order_source: source, status, items: by === ME ? items.map((i) => ({ ...i, mine: 'ordered' })) : items })
const table = (id: string, ...orders: object[]) => ({ session_id: id, orders }) as unknown as OpenTableSession
const served = (by: string) => ({ served_at: 'x', served_by_name: by, mine: by === ME ? 'touched' : null })
const label = (s: OpenTableSession) => carerLabel(s, ME, [ME, ...otherCarers(s, ME)])
const sorted = (list: OpenTableSession[], ranks: Map<string, number>) =>
  [...list].sort((a, b) => ranks.get(a.session_id)! - ranks.get(b.session_id)!).map((s) => s.session_id).join('')

describe('ai phụ trách bàn', () => {
  it('nhãn ghi mình, người khác, cả hai, hoặc chưa ai', () => {
    expect(label(table('A', order(ME)))).toBe('Đang phụ trách')
    expect(label(table('A', order(HOAN)))).toBe('Hoàn đang phụ trách')
    expect(label(table('A', order(ME, [served(HOAN)])))).toBe('Đang phụ trách cùng Hoàn')
    expect(label(table('A', order(HOAN, [served(ME)])))).toBe('Đang phụ trách cùng Hoàn')
    expect(label(table('A', order(null)))).toBe('Chưa ai phụ trách')
  })
  it('gọi ở POS và lượt đã huỷ không tính là phụ trách', () => {
    expect(isMyTable(table('A', order(ME, [{}], 'pos')))).toBe(false)
    expect(otherCarers(table('A', order(HOAN, [{}], 'pos'), order(HOAN, [{}], 'staff', 'cancelled')), ME)).toEqual([])
  })
  it('hai người trùng tên gọi thì ghi đủ họ tên', () => {
    expect(shortName(HOAN, [HOAN, 'Lê Hoàn'])).toBe(HOAN)
    expect(shortName('Người 1', [])).toBe('Người 1')
    expect(shortName(HOAN, [HOAN, ME])).toBe('Hoàn')
    expect(shortName('Nhân viên phục vụ', [])).toBe('Nhân viên phục vụ')
  })
  const a = table('A', order(HOAN))
  const b = table('B', order(null))
  it('có bàn: bàn mình gọi, bàn làm hộ, còn lại; chưa có bàn: bàn chưa ai phụ trách lên đầu', () => {
    const mine = [a, b, table('C', order(HOAN, [served(ME)])), table('D', order(ME))]
    expect(sorted(mine, rankTables(mine, ME))).toBe('DCAB')
    expect(sorted([a, b], rankTables([a, b], ME))).toBe('BA')
  })
  it('đang xem mà bấm món đã ra thì thẻ đứng yên, lần mở sau mới xếp lại', () => {
    const before = rankTables([a, b], ME)
    const next = [table('A', order(HOAN, [served(ME)])), b]
    expect(sorted(next, rankTables(next, ME, before))).toBe('BA')
    expect(sorted(next, rankTables(next, ME))).toBe('AB')
  })
})
