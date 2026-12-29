import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { OpenTableSession, SessionOrderItem } from '@/lib/actions/table-session'
import { buildWorkQueue } from '@/lib/pos-work-queue'
import type { VoidRequest } from '@/lib/void-request'
import WorkQueue from './work-queue'

const now = Date.parse('2026-12-27T12:15:00Z')

const item = (id: string, over: Partial<SessionOrderItem> = {}): SessionOrderItem => ({
  id, name: 'Bia hơi', quantity: 5, price: 15_000, toppings: [], void_type: null, void_reason: null, voided_at: null, is_gift: false, ...over,
})
const asking = (id: string, over: Partial<VoidRequest> = {}): VoidRequest => ({
  id, quantity: 2, reason: 'Khách đổi ý', status: 'pending', requested_at: '2026-12-27T12:10:00Z', requested_by_name: 'Lan', ...over,
})

function queueElement(items: SessionOrderItem[], busy = false, onDecideVoid = vi.fn()): ReactElement<Parameters<typeof WorkQueue>[0]> {
  const session: OpenTableSession = {
    session_id: 's1', table_id: 't9', table_number: 'Bàn 9', tables: [{ id: 't9', table_number: 'Bàn 9' }], is_open_ordering: true,
    status: 'open', close_reason: null, opened_at: '2026-12-27T11:00:00Z', opened_by: 'staff', last_activity_at: '2026-12-27T12:10:00Z',
    has_host: false, needs_review: false, order_count: 1, total: 75_000, unpaid_total: 75_000, cooking_count: 0, idle_timeout_minutes: 360,
    orders: [{
      id: 'o1', status: 'confirmed', created_at: '2026-12-27T11:05:00Z', total_amount: 75_000, order_source: 'staff',
      confirmed_at: null, payment_received_at: null, items,
    }],
  }
  const queue = buildWorkQueue({ sessions: [session], requests: [], reservations: [], reservationBars: new Map(), customerCalls: [], now })
  return (
    <WorkQueue items={queue} filter="orders" onFilter={vi.fn()} now={now} reservationsEnabled={false}
      sessionsById={new Map([['s1', session]])} requestsById={new Map()} reservationsById={new Map()} customerCallsById={new Map()}
      trayColors={new Map()} reminderIds={new Set()} busy={busy} requestBusyId={null} requestError={null}
      handlers={{ onOpenSession: vi.fn(), onOpenReservation: vi.fn(), onConfirmOrder: vi.fn(), onRejectOrder: vi.fn(), onDecideVoid,
        onResolveRequest: vi.fn(), onConfirmReservation: vi.fn(), onArriveReservation: vi.fn(), onSnoozeReservation: vi.fn(),
        onResolveCustomerCall: vi.fn() }} />
  )
}
const render = (items: SessionOrderItem[], busy = false) => renderToStaticMarkup(queueElement(items, busy))

/** Nút có đúng chữ này trong cây phần tử (test chạy không có DOM nên gọi thẳng onClick). */
function findButton(node: ReactNode, text: string): ReactElement<{ onClick: () => void }> | undefined {
  if (Array.isArray(node)) return node.map((n) => findButton(n, text)).find(Boolean)
  if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(node)) return undefined
  if (node.props.onClick && node.props.children === text) return node as ReactElement<{ onClick: () => void }>
  return findButton(node.props.children, text)
}

describe('thẻ xin huỷ món ở Việc cần xử lý', () => {
  it('có bàn, món ×xin / đang có, lý do, người xin, giờ và ba nút', () => {
    const html = render([item('i1', { void_request: asking('v1') })])
    for (const text of ['Bàn 9', 'Xin huỷ món', 'Bia hơi ×2 / 5', 'Lý do: Khách đổi ý', 'NV: Lan', '19:10 · 5 phút']) expect(html).toContain(text)
    const card = html.slice(html.indexOf('<li'))
    expect([...card.matchAll(/<button[^]*?<\/button>/g)].map((m) => m[0].replace(/<[^>]+>/g, ''))).toEqual([
      'Duyệt &amp; in phiếu huỷ', 'Duyệt', 'Không duyệt',
    ])
  })

  it.each([
    ['Duyệt & in phiếu huỷ', ['v1', true, true]],
    ['Duyệt', ['v1', true, false]],
    ['Không duyệt', ['v1', false, false]],
  ])('nút "%s" gửi đúng quyết định', (label, args) => {
    const onDecideVoid = vi.fn()
    const tree = WorkQueue(queueElement([item('i1', { void_request: asking('v1') })], false, onDecideVoid).props)
    findButton(tree, label)!.props.onClick()
    expect(onDecideVoid.mock.calls).toEqual([args])
  })

  it('hai dòng cùng món khác topping phân biệt được', () => {
    const html = render([
      item('i1', { void_request: asking('v1'), toppings: [{ id: 't1', name: 'Thêm đá', price: 0 }] }),
      item('i2', { void_request: asking('v2'), toppings: [{ id: 't2', name: 'Ly to', price: 5_000 }] }),
    ])
    expect(html).toContain('+ Thêm đá')
    expect(html).toContain('+ Ly to')
  })

  it('không có tên người xin: ghi Nhân viên', () => {
    const html = render([item('i1', { void_request: asking('v1', { requested_by_name: null }) })])
    expect(html).toContain('Nhân viên xin')
    expect(html).not.toContain('null')
  })

  it('đang xử lý: cả ba nút khoá', () => {
    const card = render([item('i1', { void_request: asking('v1') })], true)
    expect(card.slice(card.indexOf('<li')).match(/disabled=""/g)).toHaveLength(3)
  })
})
