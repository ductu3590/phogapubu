import { describe, expect, it } from 'vitest'
import { bellIds, buildWorkQueue, countByFilter, isReviewableOrder, orderRound, waitLabel } from './pos-work-queue'
import type { TimelineBar } from './pos-timeline'

const NOW = Date.parse('2026-10-03T12:15:00Z')
const ago = (m: number) => new Date(NOW - m * 60_000).toISOString()

const session = (orders: { id: string; status: string; created_at: string; order_source?: string }[], id = 's1') => ({
  session_id: id, status: 'open', table_number: 'Bàn 1',
  orders: orders.map((o) => ({ order_source: 'customer', ...o })),
})
const bar = (over: Partial<TimelineBar>): TimelineBar => ({ key: 'b', kind: 'reservation', start: 0, end: 0, clippedStart: false, state: 'booked', lane: 0, ...over })
const empty = { sessions: [], requests: [], reservations: [], reservationBars: new Map(), customerCalls: [], now: NOW }

describe('isReviewableOrder', () => {
  it('chỉ đơn khách/nhân viên đang chờ, bỏ ghi tay và món đặt trước', () => {
    expect(isReviewableOrder({ status: 'pending', order_source: 'customer' })).toBe(true)
    expect(isReviewableOrder({ status: 'pending', order_source: 'staff' })).toBe(true)
    expect(isReviewableOrder({ status: 'pending', order_source: 'pos' })).toBe(false)
    expect(isReviewableOrder({ status: 'pending', order_source: 'reservation_preorder' })).toBe(false)
    expect(isReviewableOrder({ status: 'confirmed', order_source: 'customer' })).toBe(false)
  })
  it('mig 128: có cờ server thì theo cờ — đơn nhân viên "tự vào bếp" vẫn pending nhưng không chờ duyệt', () => {
    expect(isReviewableOrder({ status: 'pending', order_source: 'staff', needs_pos_confirmation: false })).toBe(false)
    expect(isReviewableOrder({ status: 'pending', order_source: 'customer_zalo', needs_pos_confirmation: true })).toBe(true)
  })
})

describe('orderRound', () => {
  it('đánh số lượt theo giờ, tính cả lượt đã duyệt, bỏ ghi tay', () => {
    const s = session([
      { id: 'b', status: 'pending', created_at: ago(2) },
      { id: 'pos', status: 'confirmed', created_at: ago(5), order_source: 'pos' },
      { id: 'a', status: 'confirmed', created_at: ago(20) },
    ])
    expect(orderRound(s, 'a')).toBe(1)
    expect(orderRound(s, 'b')).toBe(2)
  })

  it('lượt bị từ chối (rejected_orders, mig 089) vẫn giữ số — khớp số lượt trên Mini App để đối chứng', () => {
    const s = {
      ...session([
        { id: 'a', status: 'confirmed', created_at: ago(30) },
        { id: 'c', status: 'pending', created_at: ago(2) },
      ]),
      rejected_orders: [{ id: 'r', status: 'cancelled', created_at: ago(10), order_source: 'customer' }],
    }
    expect(orderRound(s, 'a')).toBe(1)
    expect(orderRound(s, 'r')).toBe(2)
    expect(orderRound(s, 'c')).toBe(3)
  })
})

describe('buildWorkQueue', () => {
  it('gọi nhân viên lên trước lượt món, cùng loại thì chờ lâu lên trước', () => {
    const items = buildWorkQueue({
      ...empty,
      sessions: [session([{ id: 'o1', status: 'pending', created_at: ago(1) }, { id: 'o2', status: 'pending', created_at: ago(8) }])],
      requests: [{ id: 'r1', table_id: 't1', session_id: 's1', table_number: 'Bàn 1', created_at: ago(3), last_ping_at: ago(1), ping_count: 2 }],
    })
    expect(items.map((i) => i.key)).toEqual(['call:r1', 'order:o2', 'order:o1'])
  })

  it('đặt bàn: xung đột > trễ > đến giờ > chờ duyệt > sắp đến; quá xa thì không vào', () => {
    const items = buildWorkQueue({
      ...empty,
      reservations: [
        { reservationId: 'far', status: 'confirmed', arrivalAt: new Date(NOW + 3 * 3_600_000).toISOString(), sessionId: null },
        { reservationId: 'soon', status: 'confirmed', arrivalAt: new Date(NOW + 30 * 60_000).toISOString(), sessionId: null },
        { reservationId: 'pend', status: 'pending', arrivalAt: new Date(NOW + 5 * 3_600_000).toISOString(), sessionId: null },
        { reservationId: 'due', status: 'confirmed', arrivalAt: ago(5), sessionId: null },
        { reservationId: 'late', status: 'confirmed', arrivalAt: ago(25), sessionId: null },
        { reservationId: 'clash', status: 'confirmed', arrivalAt: new Date(NOW + 10 * 60_000).toISOString(), sessionId: null },
        { reservationId: 'here', status: 'confirmed', arrivalAt: ago(40), sessionId: 's9' },
      ],
      reservationBars: new Map([
        ['late', bar({ state: 'late', lateMinutes: 25 })],
        ['clash', bar({ state: 'late', conflict: true })],
      ]),
    })
    expect(items.map((i) => i.key)).toEqual(['res:clash', 'res:late', 'res:due', 'res:pend', 'res:soon'])
    expect(items[0].tone).toBe('critical')
    expect(items.at(-1)!.tone).toBe('accent')
  })

  it('đếm theo bộ lọc', () => {
    const items = buildWorkQueue({
      ...empty,
      sessions: [session([{ id: 'o1', status: 'pending', created_at: ago(1) }])],
      customerCalls: [{ taskId: 'c1', reservationId: 'x', arrivalAt: ago(-60), dueAt: ago(1) }],
    })
    expect(countByFilter(items)).toEqual({ all: 2, orders: 1, calls: 0, booking: 1 })
  })
})

describe('waitLabel', () => {
  it('ghi thời gian chờ dễ đọc', () => {
    expect(waitLabel(NOW - 20_000, NOW)).toBe('vừa xong')
    expect(waitLabel(NOW - 3 * 60_000, NOW)).toBe('3 phút')
    expect(waitLabel(NOW - 65 * 60_000, NOW)).toBe('1 giờ 5 phút')
  })
})

describe('gộp gọi nhắc khách vào thẻ đặt bàn', () => {
  it('cùng một đặt bàn → MỘT thẻ đặt bàn mang việc gọi nhắc', () => {
    const items = buildWorkQueue({
      ...empty,
      reservations: [{ reservationId: 'r1', status: 'confirmed', arrivalAt: new Date(NOW + 33 * 60_000).toISOString(), sessionId: null }],
      customerCalls: [{ taskId: 'c1', reservationId: 'r1', arrivalAt: new Date(NOW + 33 * 60_000).toISOString(), dueAt: ago(27) }],
    })
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ kind: 'reservation', reservationId: 'r1', callTaskId: 'c1' })
  })

  it('đặt bàn còn xa nhưng đã tới hạn gọi nhắc → vẫn một thẻ đặt bàn', () => {
    const items = buildWorkQueue({
      ...empty,
      reservations: [{ reservationId: 'r1', status: 'confirmed', arrivalAt: new Date(NOW + 90 * 60_000).toISOString(), sessionId: null }],
      customerCalls: [{ taskId: 'c1', reservationId: 'r1', arrivalAt: new Date(NOW + 90 * 60_000).toISOString(), dueAt: ago(1) }],
    })
    expect(items.map((i) => i.kind)).toEqual(['reservation'])
  })

  it('không thấy đặt bàn tương ứng → giữ thẻ gọi nhắc riêng', () => {
    const items = buildWorkQueue({ ...empty, customerCalls: [{ taskId: 'c1', reservationId: 'x', arrivalAt: ago(-60), dueAt: ago(1) }] })
    expect(items.map((i) => i.kind)).toEqual(['customer-call'])
  })
})

describe('xin huỷ món', () => {
  const voidReq = (id: string, minutes: number, status: 'pending' | 'rejected' = 'pending') => ({
    id, quantity: 2, reason: 'Khách đổi ý', status, requested_at: ago(minutes), requested_by_name: 'Lan',
  })
  const asking = (over: { status?: string } = {}) => ({
    session_id: 's1', status: 'open', table_number: 'Bàn 1', ...over,
    orders: [
      { id: 'o1', status: 'confirmed', created_at: ago(30), order_source: 'staff', items: [
        { id: 'i1', void_request: voidReq('v1', 2) },
        { id: 'i2', void_request: voidReq('v2', 9) },
        { id: 'i3', void_request: voidReq('v3', 9, 'rejected') },
        { id: 'i4', void_request: null },
        { id: 'i5' },
      ] },
      { id: 'o2', status: 'pending', created_at: ago(1), order_source: 'staff', items: [{ id: 'i6' }] },
    ],
  })

  it('mỗi yêu cầu chờ đúng một thẻ, sau lượt món, chờ lâu lên trước; bị từ chối thì không', () => {
    const items = buildWorkQueue({
      ...empty,
      sessions: [asking()],
      reservations: [{ reservationId: 'late', status: 'confirmed', arrivalAt: ago(25), sessionId: null }],
      reservationBars: new Map([['late', bar({ state: 'late', lateMinutes: 25, conflict: true })]]),
    })
    expect(items.map((i) => i.key)).toEqual(['order:o2', 'void:v2', 'void:v1', 'res:late'])
    expect(items[2]).toEqual({
      kind: 'void', key: 'void:v1', filter: 'orders', tone: 'critical', since: NOW - 2 * 60_000,
      sessionId: 's1', orderId: 'o1', itemId: 'i1', requestId: 'v1',
    })
    expect(countByFilter(items)).toEqual({ all: 4, orders: 3, calls: 0, booking: 1 })
  })

  it('phiên không còn mở thì không có thẻ, không kêu chuông', () => {
    const closed = asking({ status: 'closed' })
    expect(buildWorkQueue({ ...empty, sessions: [closed] })).toEqual([])
    expect(bellIds([closed])).toEqual(new Set())
  })

  it('chuông: đơn chờ duyệt và yêu cầu huỷ đang chờ', () => {
    expect(bellIds([asking()])).toEqual(new Set(['o2', 'v1', 'v2']))
  })
})
