import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { OpenTableSession, SessionOrderItem, SessionOrderRow } from '@/lib/actions/table-session'
import type { ReservationPreorderRow } from '@/lib/actions/reservation-preorders'
import { groupBillLines, type BillLot } from '@/lib/bill-lines'
import BillLines, { BillLineRow, BillSearch } from './bill-lines'
import PosBillPanel, { PaymentView } from './bill-panel'

const item = (id: string, over: Partial<SessionOrderItem> = {}): SessionOrderItem => ({
  id, name: 'Bia hơi', quantity: 1, price: 15_000, toppings: [], void_type: null, void_reason: null, voided_at: null, is_gift: false, ...over,
})
const order = (id: string, at: string, items: SessionOrderItem[], over: Partial<SessionOrderRow> = {}): SessionOrderRow => ({
  id, status: 'confirmed', created_at: `2026-12-27T${at}:00Z`, total_amount: 0, order_source: 'staff', confirmed_at: null,
  payment_received_at: null, items, ...over,
})
const session = (orders: SessionOrderRow[], over: Partial<OpenTableSession> = {}): OpenTableSession => ({
  session_id: 's1', table_id: 't5', table_number: 'Bàn 5', tables: [{ id: 't5', table_number: 'Bàn 5' }], is_open_ordering: false,
  status: 'open', close_reason: null, opened_at: new Date().toISOString(), opened_by: 'staff', last_activity_at: new Date().toISOString(),
  has_host: false, needs_review: false, order_count: orders.length, total: 90_000, unpaid_total: 90_000, cooking_count: 0,
  idle_timeout_minutes: 360, orders, ...over,
})
const s = session([
  order('o1', '11:00', [item('a', { quantity: 2 }), item('b', { name: 'Lạc rang' })]),
  order('o3', '12:20', [item('c', { quantity: 3 })]),
])
const lines = groupBillLines(s.orders.map((o) => ({ s, o })))
const handlers = { busy: false, onAdjust: vi.fn(), onQty: vi.fn(), onRestore: vi.fn() }
const labelOf = (lot: BillLot) => `lô ${lot.order.id}`

describe('BillLines', () => {
  it('dòng gộp đóng: x5, 75.000đ, không menu; dòng một lượt có menu như cũ', () => {
    const html = renderToStaticMarkup(<BillLines lines={lines} labelOf={labelOf} {...handlers} />)
    expect(html).toContain('x5')
    expect(html).toContain('75.000đ')
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('aria-label="Điều chỉnh Bia hơi')
    expect(html).toContain('aria-label="Điều chỉnh Lạc rang"')
    expect(html).not.toContain('lô o1')
  })

  it('mở dòng gộp: từng lượt có nhãn, số lượng, menu riêng và lịch sử sửa số lượng', () => {
    const line = groupBillLines([
      { s, o: order('o1', '11:00', [item('a', { quantity: 2 })]) },
      { s, o: order('o3', '12:20', [item('c', { quantity: 3, qty_changes: [{ old_quantity: 1, new_quantity: 3, reason: 'Khách gọi thêm', changed_at: '' }] })]) },
    ])[0]
    const html = renderToStaticMarkup(<ul><BillLineRow line={line} expanded onToggle={vi.fn()} labelOf={labelOf} {...handlers} /></ul>)
    expect(html).toContain('aria-expanded="true"')
    for (const text of ['lô o1', 'lô o3', 'x2', 'x3', 'SL 1→3', 'Khách gọi thêm']) expect(html).toContain(text)
    expect(html.match(/aria-label="Điều chỉnh Bia hơi · lô o\d"/g)).toHaveLength(2)
  })

  it('món đã bỏ / đã tặng ghi lượt để phân biệt hai dòng giống hệt nhau; món thường thì không', () => {
    const at = (id: string, over: Partial<SessionOrderItem>) => ({ s, o: order(id, '11:00', [item(`i-${id}`, over)]) })
    const render = (entries: Parameters<typeof groupBillLines>[0]) =>
      renderToStaticMarkup(<BillLines lines={groupBillLines(entries)} labelOf={labelOf} {...handlers} />)
    const voided = render([at('o1', { void_type: 'cancelled' }), at('o3', { void_type: 'cancelled' }), at('o4', { void_type: 'gift', is_gift: true })])
    for (const id of ['o1', 'o3', 'o4']) expect(voided.split(`>lô ${id}<`)).toHaveLength(2)
    expect(render([at('o1', {})])).not.toContain('lô o1')
  })

  it('nhiều mâm: tên mâm đứng đầu từng nhóm', () => {
    const s2 = session([], { session_id: 's2', table_number: 'Bàn 6' })
    const two = groupBillLines([{ s, o: s.orders[0] }, { s: s2, o: order('o9', '10:00', [item('z')]) }])
    const html = renderToStaticMarkup(<BillLines lines={two} labelOf={labelOf} sessionName={(x) => x.table_number} {...handlers} />)
    expect(html.match(/Bàn 5/g)).toHaveLength(1)
    expect(html.match(/Bàn 6/g)).toHaveLength(1)
    expect(html.indexOf('Bàn 5')).toBeLessThan(html.indexOf('Bàn 6'))
  })

  it('ô tìm: đang lọc ghi số dòng; không khớp báo rõ', () => {
    const view = (query: string, shown: number) => renderToStaticMarkup(<BillSearch query={query} onChange={vi.fn()} shown={shown} total={4} />)
    expect(view('', 4)).toContain('placeholder="Tìm món đã gọi…"')
    expect(view('  ', 4)).not.toContain('Đang hiện')
    expect(view('bia', 1)).toContain('Đang hiện 1/4 món')
    expect(view('xyz', 0)).toContain('Không có món nào khớp từ khoá này.')
  })
})

const asking = (quantity: number, status: 'pending' | 'rejected' = 'pending') => ({
  id: `v${quantity}`, quantity, reason: 'Khách đổi ý', status, requested_at: '2026-12-27T12:30:00Z', requested_by_name: 'Lan',
})

describe('nhãn Đang xin huỷ', () => {
  const at = (id: string, over: Partial<SessionOrderItem>) => ({ s, o: order(id, '11:00', [item(`i-${id}`, over)]) })
  const render = (entries: Parameters<typeof groupBillLines>[0]) =>
    renderToStaticMarkup(<BillLines lines={groupBillLines(entries)} labelOf={labelOf} {...handlers} />)

  it('dòng một lượt', () => {
    expect(render([at('o1', { quantity: 5, void_request: asking(2) })])).toContain('Đang xin huỷ ×2')
  })

  it('dòng gộp đang đóng vẫn thấy, cộng các lượt đang xin', () => {
    const html = render([at('o1', { quantity: 5, void_request: asking(2) }), at('o3', { quantity: 3 })])
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('Đang xin huỷ ×2')
    expect(render([at('o1', { quantity: 5, void_request: asking(2) }), at('o3', { quantity: 3, void_request: asking(1) })])).toContain('Đang xin huỷ ×3')
  })

  it('mở dòng gộp: nhãn nằm đúng ở lượt đang xin', () => {
    const line = groupBillLines([at('o1', { quantity: 5, void_request: asking(2) }), at('o3', { quantity: 3 })])[0]
    const html = renderToStaticMarkup(<ul><BillLineRow line={line} expanded onToggle={vi.fn()} labelOf={labelOf} {...handlers} /></ul>)
    const lots = html.slice(html.indexOf('lô o1'))
    expect(lots.slice(0, lots.indexOf('lô o3'))).toContain('Đang xin huỷ ×2')
    expect(lots.slice(lots.indexOf('lô o3'))).not.toContain('Đang xin huỷ')
  })

  it('không được duyệt thì không có nhãn', () => {
    expect(render([at('o1', { void_request: asking(1, 'rejected') })])).not.toContain('Đang xin huỷ')
  })
})

const preorder = { orderId: 'p1', needsPrint: true, needsReview: false, releasedRevision: 0 } as ReservationPreorderRow

function panel(value: OpenTableSession, preorders: ReservationPreorderRow[] = []) {
  return renderToStaticMarkup(
    <PosBillPanel now={Date.now()} loadDebtCustomers={async () => ({ ok: true, customers: [] })} selected={value} picked={[]} freeTables={[]} moveTargets={[]} moveAreas={[]}
      onMoveTable={vi.fn()} onMoveTray={vi.fn()} otherSessions={[]} trayColors={new Map()} busy={false}
      onPay={vi.fn()} onPrint={vi.fn()} onReset={vi.fn()} onAddTable={vi.fn()}
      onMergeInto={vi.fn()} onReleaseHost={vi.fn()} onConfirmOrder={vi.fn()} onRejectOrder={vi.fn()}
      onPrintOrder={vi.fn()} onOpenManualOrder={vi.fn()} onVoidOrderItem={vi.fn()} onSetItemQuantity={async () => ({ ok: true })}
      onRestoreOrderItem={vi.fn()} onSetDiscount={async () => ({ ok: true })} onClearPick={vi.fn()} onEditInfo={vi.fn()}
      onDismiss={vi.fn()} preorders={preorders} onPrintPreorder={async () => ({ ok: true })} />,
  )
}

describe('tab Hoá đơn', () => {
  it('có ô tìm, số trên tab là số dòng sau khi gộp, không còn đầu lượt', () => {
    const html = panel(s)
    expect(html).toContain('Tìm món đã gọi…')
    expect(html).toContain('Hoá đơn (2)')
    expect(html).not.toContain('Lượt #01')
  })

  it('đơn đã huỷ không lọt vào dòng gộp', () => {
    const html = panel(session([...s.orders, order('o4', '13:00', [item('x', { quantity: 7 })], { status: 'cancelled' })]))
    expect(html).toContain('x5')
    expect(html).not.toContain('x12')
    expect(html).not.toContain('x7')
  })

  it('đơn đặt trước (kể cả chưa có món) vẫn có dòng riêng kèm nút In 2 liên', () => {
    const html = panel(session([order('p1', '09:00', [], { order_source: 'reservation_preorder' })]), [preorder])
    expect(html).toContain('Món đặt trước</b> · ')
    expect(html).toContain('In 2 liên')
  })
})

describe('PaymentView gộp món', () => {
  const pay = (list: OpenTableSession[]) => renderToStaticMarkup(
      <PaymentView title="Bàn 5" list={list} goods={90_000} paid={0} expiredNote={null} discount={0} discountLabel=""
        discountError={null} onEditDiscount={vi.fn()} total={90_000} busy={false} onAdjust={vi.fn()} onQty={vi.fn()}
        onRestore={vi.fn()} onBack={vi.fn()} onDismiss={vi.fn()} onPay={vi.fn()} onPrint={vi.fn()} loadDebtCustomers={vi.fn()} />,
    )

  it('đầu danh sách đếm số dòng sau khi gộp', () => {
    const html = pay([s])
    expect(html).toContain('2 món')
    expect(html).toContain('x5')
    expect(html).not.toContain('Tìm món đã gọi')
    expect(html).not.toContain('đang xin huỷ')
  })

  it('còn yêu cầu huỷ đang chờ: báo số món trên mọi mâm, nút thu vẫn bấm được', () => {
    const one = session([order('o1', '11:00', [item('a', { void_request: asking(1) }), item('b', { void_request: asking(1, 'rejected') })])])
    const two = session([order('o2', '11:00', [item('c', { void_request: asking(1) })])], { session_id: 's2' })
    const html = pay([one, two])
    expect(html).toContain('Còn 2 món đang xin huỷ')
    // Chuyển khoản / tiền mặt đủ: nút thu giống hệt lúc không có yêu cầu chờ.
    const payButton = (text: string) => text.match(/<button[^>]*>(?:(?!<\/button>)[^])*Xác nhận(?:(?!<\/button>)[^])*<\/button>/)?.[0]
    expect(payButton(html)).toBeDefined()
    expect(payButton(html)).not.toContain('disabled=""')
  })
})
