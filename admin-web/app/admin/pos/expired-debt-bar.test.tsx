import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { OpenTableSession } from '@/lib/actions/table-session'
import { expiredByDay, expiredDebtSummary, ExpiredSessions } from './expired-sessions'

const session = (over: Partial<OpenTableSession>): OpenTableSession => ({
  session_id: 's', table_id: 't', table_number: 'Bàn 1', tables: [], is_open_ordering: false,
  status: 'open', close_reason: null, opened_at: '2026-11-11T10:00:00Z', opened_by: 'customer',
  last_activity_at: '2026-11-11T10:00:00Z', has_host: false, needs_review: false, order_count: 1,
  total: 100_000, unpaid_total: 100_000, cooking_count: 0, idle_timeout_minutes: 360, orders: [],
  ...over,
} as OpenTableSession)

const expired = (id: string, unpaid: number, openedAt = '2026-11-11T10:00:00Z') =>
  session({ session_id: id, table_number: id, status: 'closed', close_reason: 'expired', needs_review: true, unpaid_total: unpaid, opened_at: openedAt })

const view = (sessions: OpenTableSession[], open: boolean) =>
  renderToStaticMarkup(<ExpiredSessions sessions={sessions} selectedSessionId={null} open={open} onToggle={vi.fn()} onOpen={vi.fn()} />)

describe('bàn hết hạn còn tiền chưa thu: một dòng, bấm mới xổ', () => {
  it('không có phiên hết hạn còn nợ → không vẽ gì', () => {
    expect(expiredDebtSummary([session({}), expired('paid', 0)])).toBeNull()
    expect(view([session({}), expired('paid', 0)], true)).toBe('')
  })

  it('đóng: chỉ số bàn và tổng tiền', () => {
    const list = [session({}), expired('S11', 150_000), expired('S21', 250_000), expired('paid', 0)]
    expect(expiredDebtSummary(list)).toEqual({ count: 2, total: 400_000 })
    const html = view(list, false)
    expect(html).toContain('2 bàn chưa thu · 400.000đ')
    expect(html).not.toContain('S11')
  })

  it('mở: chia ngày theo giờ Việt Nam, ngày mới nhất trước, có giờ mở bàn', () => {
    // 17:30Z ngày 11 = 00:30 ngày 12 ở Việt Nam.
    const list = [expired('B', 1_000, '2026-11-11T17:30:00Z'), expired('A', 2_000, '2026-11-11T05:08:00Z')]
    expect(expiredByDay(list).map((g) => [g.day, g.rows.map((s) => s.session_id)])).toEqual([['12/11', ['B']], ['11/11', ['A']]])
    const html = view(list, true)
    for (const text of ['12/11 · 1 bàn', 'mở 00:30', 'mở 12:08', '2.000đ', 'Thu gọn']) expect(html).toContain(text)
  })
})
