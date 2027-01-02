import { describe, expect, it } from 'vitest'
import { mapStaffOrderRow, mergeStaffOrders, type StaffOrder } from './types'

const order = (id: string, minute: number, sessionId: string | null, status = 'pending') =>
  ({ id, createdAt: `2026-12-29T10:${String(minute).padStart(2, '0')}:00+00:00`, sessionId, status }) as StaffOrder
const ids = (rows: StaffOrder[]) => rows.map((o) => o.id)

describe('mapStaffOrderRow: nhân viên luôn thấy số bàn', () => {
  const t = (n: string, released_at: string | null = null) => ({ released_at, tables: { table_number: n } })
  const booking = (...reservation_tables: unknown[]) => ({ arrival_at: '2027-01-02T12:20:00Z', reservation_tables })
  it('đơn thường lấy bàn của đơn', () => {
    expect(mapStaffOrderRow({ session_id: 's', tables: { table_number: 'S31' }, reservations: null })).toMatchObject({ tableNumber: 'S31', arrivalAt: null })
  })
  it('món đặt trước, khách chưa đến: các bàn đang giữ, bỏ bàn đã nhả, kèm giờ hẹn', () => {
    expect(mapStaffOrderRow({ session_id: null, tables: null, reservations: booking(t('S22'), t('S9'), t('S1', '2027-01-02T10:00:00Z')) }))
      .toMatchObject({ tableNumber: 'S9, S22', arrivalAt: '2027-01-02T12:20:00Z' })
    expect(mapStaffOrderRow({ session_id: null, tables: null, reservations: booking() }).tableNumber).toBe('Chưa xếp bàn')
  })
  it('khách đã đến: bàn của đơn, không còn ghi giờ hẹn; đơn không bàn thì nói rõ', () => {
    expect(mapStaffOrderRow({ session_id: 's', tables: { table_number: 'V2' }, reservations: booking(t('S22')) })).toMatchObject({ tableNumber: 'V2', arrivalAt: null })
    expect(mapStaffOrderRow({ session_id: null, tables: null, reservations: null }).tableNumber).toBe('Không có bàn')
  })
})

describe('mergeStaffOrders', () => {
  const now = [order('c', 3, 'S2'), order('b', 2, 'S1'), order('a', 1, 'S1'), order('le', 0, null)]

  it('đơn mới vào đúng chỗ theo giờ, đơn phiên khác giữ nguyên', () => {
    const next = mergeStaffOrders(now, { sessionIds: ['S1'], orderIds: [] }, [order('d', 4, 'S1'), order('b', 2, 'S1', 'ready'), order('a', 1, 'S1')])
    expect(ids(next)).toEqual(['d', 'c', 'b', 'a', 'le'])
    expect(next[2].status).toBe('ready')
  })
  it('bill thu xong: mọi đơn của phiên đó rời danh sách', () => {
    expect(ids(mergeStaffOrders(now, { sessionIds: ['S1'], orderIds: [] }, []))).toEqual(['c', 'le'])
  })
  it('đơn không gắn phiên xong thì rời, đơn khác không đụng', () => {
    expect(ids(mergeStaffOrders(now, { sessionIds: [], orderIds: ['le'] }, []))).toEqual(['c', 'b', 'a'])
  })
  it('đơn dời sang phiên khác không bị nhân đôi', () => {
    const next = mergeStaffOrders(now, { sessionIds: ['S1', 'S2'], orderIds: [] }, [order('c', 3, 'S2'), order('b', 2, 'S2'), order('a', 1, 'S1')])
    expect(ids(next)).toEqual(['c', 'b', 'a', 'le'])
  })
})
