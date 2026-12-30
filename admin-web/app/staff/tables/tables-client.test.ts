import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import TablesClient, { MoreActions, voidSheetTitle } from './tables-client'
import type { SessionOrderItem, SessionOrderRow } from '@/lib/actions/table-session'
import type { OpenTableSession } from '@/lib/actions/table-session'

vi.stubGlobal('React', React)
vi.mock('@/lib/actions/table-session', () => ({}))
vi.mock('@/lib/actions/service-requests', () => ({}))
vi.mock('@/lib/actions/void-requests', () => ({}))

const session: OpenTableSession = {
  session_id: 'session1', table_id: 't1', table_number: 'Bàn 1', tables: [{ id: 't1', table_number: 'Bàn 1' }],
  is_open_ordering: false, status: 'closed', close_reason: 'timeout', opened_at: '2026-09-14T01:00:00Z',
  opened_by: 'staff', last_activity_at: '2026-09-14T01:00:00Z', has_host: false, needs_review: true,
  order_count: 0, total: 20000, unpaid_total: 20000, cooking_count: 0, idle_timeout_minutes: 420, orders: [],
}
const OPEN: Partial<OpenTableSession> = { status: 'open', close_reason: null, needs_review: false }
const render = (canReset: boolean, minutes: number | null = 420, patch: Partial<OpenTableSession> = {}) =>
  renderToStaticMarkup(React.createElement(TablesClient, {
    storeId: 's1', canReset, paymentTiming: 'postpay', allTables: [],
    initialSessions: [{ ...session, idle_timeout_minutes: minutes, ...patch }], initialError: null,
    areas: [],
  }))

// Quyết định "Chỉ thu tiền ở POS": màn nhân viên không còn nút thu, sheet chọn phương tiện hay gộp bill
// cho BẤT KỲ vai nào. Bàn trả sau chỉ thu ở POS → Thanh toán.
const COLLECT_UI = ['Thu tiền &amp; đóng bàn', 'Khách trả bằng gì', 'Tiền mặt', 'Chuyển khoản', 'Gộp ', 'gộp bill', 'type="checkbox"']
const POS_HINT = 'Thu tiền ở POS (Thanh toán)'

describe('staff tables permissions and timeout UI', () => {
  it('nhân viên: chỉ xem bill; không in bill, không thu tiền, không bỏ bàn, không ghép / nhập mâm', () => {
    const html = render(false)
    expect(html).toContain('20.000đ')
    expect(html).not.toContain('Ghép mâm')
    expect(html).not.toContain('Nhập vào mâm khác')
    expect(html).not.toContain('Chuyển quyền gọi món')
    expect(html).not.toContain('In bill')
    // Phiên hết hạn còn nợ gom xuống mục riêng cuối danh sách (2026-10-09).
    expect(html).toContain('Phiên hết hạn chưa thu (1)')
    expect(html).toContain('Báo thu ngân / chủ quán xử lý trên máy POS.')
    expect(html).not.toContain(POS_HINT)
    for (const text of COLLECT_UI) expect(html).not.toContain(text)
    expect(html).not.toContain('Bỏ bàn')
  })
  it('chủ quán / quản lý / thu ngân: cũng không có nút thu tiền, gộp bill hay in bill', () => {
    for (const html of [render(true), render(true, 420, OPEN)]) {
      for (const text of COLLECT_UI) expect(html).not.toContain(text)
      expect(html).not.toContain(POS_HINT)
      expect(html).not.toContain('In bill')
      expect(html).toContain('Thao tác khác')
    }
    // Phiên hết hạn còn nợ: vai quầy được nhắc thu ở POS hoặc bỏ bàn (nút Bỏ bàn nằm trong "Thao tác khác").
    expect(render(true)).toContain('Thu nốt tiền ở POS (Thanh toán) hoặc bỏ bàn để dọn khỏi danh sách.')
    expect(render(true, 420, OPEN)).not.toContain('Phiên hết hạn chưa thu')
  })
  it('timeout theo quán và câu chung khi thiếu cấu hình', () => {
    expect(render(false)).toContain('7 giờ không hoạt động')
    expect(render(false, 360)).toContain('6 giờ không hoạt động')
    expect(render(false, null)).toContain('Phiên đã hết hạn do không hoạt động')
    expect(render(false, null)).not.toContain('6 giờ')
  })
})

describe('tên khách và ghi chú của bàn', () => {
  const INFO_ROW = 'Tên khách và ghi chú'
  const more = (canReset: boolean, patch: Partial<OpenTableSession> = {}) =>
    renderToStaticMarkup(React.createElement(MoreActions, {
      session: { ...session, ...OPEN, ...patch }, canReset, busy: false, canAddTable: true, onOpen: () => {},
    }))

  it('thẻ bàn hiện tên khách, số khách và ghi chú', () => {
    const html = render(false, 420, { ...OPEN, guest_name: 'Anh Long', party_size: 6, note: 'Dị ứng lạc' })
    expect(html).toContain('Anh Long · 6 khách')
    expect(html).toContain('Dị ứng lạc')
  })
  it('hộp "Thao tác khác": nhân viên phục vụ cũng sửa được, dù không được bỏ bàn', () => {
    expect(more(false)).toContain(INFO_ROW)
    expect(more(false)).not.toContain('Bỏ bàn')
    expect(more(true)).toContain(INFO_ROW)
    expect(more(true)).toContain('Bỏ bàn')
  })
  it('phiên hết hạn không có dòng sửa', () => {
    expect(more(true, { status: 'closed', needs_review: true })).not.toContain(INFO_ROW)
  })
})

describe('xin huỷ món trên thẻ bàn', () => {
  const item = (patch: Partial<SessionOrderItem> = {}): SessionOrderItem => ({
    id: 'i1', name: 'Lạc rang', price: 20000, quantity: 1,
    toppings: [], void_type: null, void_reason: null, voided_at: null, is_gift: false, ...patch,
  })
  const request = (status: 'pending' | 'rejected', quantity = 1) => ({
    id: 'v1', quantity, reason: 'Hết đồ', status, requested_at: '2026-09-14T01:05:00Z', requested_by_name: null,
  })
  const order = (items: SessionOrderItem[], patch: Partial<SessionOrderRow> = {}): SessionOrderRow => ({
    id: 'o1', status: 'confirmed', order_source: 'customer', created_at: '2026-09-14T01:05:00Z',
    payment_received_at: null, items, ...patch,
  } as SessionOrderRow)
  const card = (orders: SessionOrderRow[], patch: Partial<OpenTableSession> = OPEN) =>
    render(false, 420, { ...patch, orders })
  /** Thẻ <button> mở đầu của nút có tên truy cập đúng bằng `name`. */
  const button = (html: string, name: string) => html.match(new RegExp(`<button[^>]*aria-label="${name}"[^>]*>`))?.[0]

  it('mỗi món một dòng, món xin được có nút Xin huỷ chỉ có icon, 48px; tiền trên thẻ giữ nguyên', () => {
    const html = card([order([item({ name: 'Bia hơi', quantity: 5 }), item({ id: 'i2' })])])
    expect(html).toContain('Bia hơi ×5')
    expect(html).toContain('Lạc rang ×1')
    expect(html).not.toContain('Bia hơi ×5, ')
    expect(html).toContain('Đã nhận')
    for (const name of ['Xin huỷ Bia hơi', 'Xin huỷ Lạc rang']) {
      expect(button(html, name)).toContain('size-12')
    }
    expect(html).toContain('20.000đ')
  })

  it('đang chờ duyệt: ghi số đang xin, không còn nút', () => {
    const html = card([order([item({ quantity: 5, void_request: request('pending', 2) })])])
    expect(html).toContain('Đang xin huỷ ×2')
    expect(button(html, 'Xin huỷ Lạc rang')).toBeUndefined()
    expect(html).not.toContain('Xin lại')
  })

  it('bị từ chối: ghi Không được duyệt và nút Xin lại', () => {
    const html = card([order([item({ void_request: request('rejected') })])])
    expect(html).toContain('Không được duyệt')
    expect(button(html, 'Xin lại huỷ Lạc rang')).toBeDefined()
  })

  it('thu ngân đã huỷ một phần: ghi Đã huỷ ×tổng các lần giảm, nút Xin huỷ vẫn còn', () => {
    const change = (old_quantity: number, new_quantity: number) =>
      ({ old_quantity, new_quantity, reason: 'Hết đồ', changed_at: '2026-09-14T01:10:00Z' })
    const html = card([order([item({ quantity: 3, qty_changes: [change(5, 3), change(3, 4), change(4, 3)] })])])
    expect(html).toContain('Lạc rang ×3')
    expect(html).toContain('Đã huỷ ×3')
    expect(button(html, 'Xin huỷ Lạc rang')).toBeDefined()
    // Đang xin tiếp, hoặc bàn hết hạn: vẫn thấy phần đã huỷ
    expect(card([order([item({ quantity: 3, qty_changes: [change(5, 3)], void_request: request('pending') })])])).toContain('Đã huỷ ×2')
    expect(card([order([item({ quantity: 3, qty_changes: [change(5, 3)] })])], {})).toContain('Đã huỷ ×2')
    // Chỉ tăng, không có lịch sử, hoặc cả dòng đã bỏ / tặng thì không ghi
    for (const patch of [
      { qty_changes: [change(1, 3)] }, { qty_changes: [] }, {},
      { qty_changes: [change(5, 3)], void_type: 'cancelled' as const }, { qty_changes: [change(5, 3)], void_type: 'gift' as const },
    ]) expect(card([order([item(patch)])])).not.toContain('Đã huỷ ×')
  })

  it('món đã huỷ gạch ngang, món tặng ghi Tặng, đều không có nút', () => {
    const cancelled = card([order([item({ void_type: 'cancelled' })])])
    expect(cancelled).toMatch(/line-through[^>]*>Lạc rang ×1</)
    expect(cancelled).toContain('Đã huỷ')
    const gift = card([order([item({ void_type: 'gift', is_gift: true })])])
    expect(gift).toContain('>Tặng<')
    expect(gift).not.toContain('line-through')
    for (const html of [cancelled, gift]) expect(html).not.toContain('Xin huỷ')
  })

  it('lượt chưa duyệt, lượt đã thu, lượt đã huỷ, bàn hết hạn không có nút', () => {
    for (const html of [
      card([order([item()], { status: 'pending', needs_pos_confirmation: true })]),
      card([order([item()], { payment_received_at: '2026-09-14T02:00:00Z' })]),
      card([order([item()], { status: 'cancelled' })]),
      card([order([item()])], {}),
      card([order([item({ void_request: request('rejected') })])], {}),
    ]) {
      expect(html).toContain('Lạc rang ×1')
      expect(html).not.toContain('Xin huỷ')
      expect(html).not.toContain('Xin lại')
    }
  })

  it('hai nút chỉ có icon, không có chữ', () => {
    const html = card([order([item({ served_at: null, served_by_name: null })])])
    expect(html).not.toMatch(/>(Xin huỷ|Xin lại|Đã ra)</)
  })

  it('món chưa ra có nút xác nhận; đã ra thì ghi giờ, người bấm và đếm trên thẻ', () => {
    const html = card([order([
      item({ served_at: '2026-09-14T01:20:00Z', served_by_name: 'Trần Thị Lan' }),
      item({ id: 'i2', name: 'Bia hơi', served_at: null, served_by_name: null }),
    ])])
    expect(button(html, 'Xác nhận đã ra Bia hơi')).toContain('aria-pressed="false"')
    expect(button(html, 'Đã ra Lạc rang, bấm để bỏ xác nhận')).toContain('aria-pressed="true"')
    expect(html).toContain('Đã ra 08:20 · Trần Thị Lan')
    expect(html).toContain('Đã ra 1/2 món')
    // Món đã mang ra thì hết nút xin huỷ, món chưa ra vẫn còn.
    expect(button(html, 'Xin huỷ Lạc rang')).toBeUndefined()
    expect(button(html, 'Xin huỷ Bia hơi')).toBeDefined()
  })

  it('không có nút xác nhận khi lượt chưa duyệt, món đã huỷ, bàn hết hạn hoặc DB chưa có mig 172; món tặng thì có', () => {
    const waiting = { served_at: null, served_by_name: null }
    for (const html of [
      card([order([item(waiting)], { status: 'pending', needs_pos_confirmation: true })]),
      card([order([item({ ...waiting, void_type: 'cancelled' })])]),
      card([order([item(waiting)])], {}),
      card([order([item()])]),
    ]) {
      expect(html).not.toContain('Xác nhận đã ra')
      expect(html).not.toMatch(/Đã ra \d/)
    }
    expect(card([order([item({ ...waiting, void_type: 'gift', is_gift: true })])])).toContain('Xác nhận đã ra Lạc rang')
  })

  it('hai dòng cùng món khác topping phân biệt được: chữ trên thẻ, tên nút, tiêu đề ngăn kéo', () => {
    const topping = (name: string) => ({ id: name, name, price: 5000 })
    const a = item({ id: 'a', name: 'Trà sữa', toppings: [topping('Trân châu'), topping('Thạch')] })
    const b = item({ id: 'b', name: 'Trà sữa', toppings: [topping('Pudding')] })
    const html = card([order([a, b])])
    expect(html).toContain('>+ Trân châu, Thạch<')
    expect(html).toContain('>+ Pudding<')
    expect(button(html, 'Xin huỷ Trà sữa \\+ Trân châu, Thạch')).toBeDefined()
    expect(button(html, 'Xin huỷ Trà sữa \\+ Pudding')).toBeDefined()
    expect(voidSheetTitle(a, 'Bàn 1')).toBe('Xin huỷ: Trà sữa + Trân châu, Thạch ×1 · Bàn 1')
    expect(voidSheetTitle(b, 'Bàn 1')).toBe('Xin huỷ: Trà sữa + Pudding ×1 · Bàn 1')
  })

  it('món không có topping (kể cả thiếu hẳn trường) không thêm dòng phụ', () => {
    for (const patch of [{ toppings: [] }, { toppings: undefined as unknown as [] }]) {
      const html = card([order([item(patch)])])
      expect(button(html, 'Xin huỷ Lạc rang')).toBeDefined()
      expect(html).not.toContain('>+ ')
    }
  })

  it('lượt không có món', () => {
    expect(card([order([])])).toContain('Không có món')
  })
})
