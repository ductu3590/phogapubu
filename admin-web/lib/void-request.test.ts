import { describe, expect, it } from 'vitest'
import type { OpenTableSession, SessionOrderItem, SessionOrderRow } from '@/lib/actions/table-session'
import { canRequestVoid, cutQuantity, pendingVoid, pendingVoidCount, type VoidRequest } from './void-request'

const request = (status: VoidRequest['status']): VoidRequest => ({
  id: 'r1', quantity: 1, reason: 'Hết đồ', status, requested_at: '2026-12-29T10:00:00Z', requested_by_name: 'Lan',
})
const item = (patch: Partial<SessionOrderItem> = {}): SessionOrderItem => ({
  id: 'i1', name: 'Lạc rang', price: 20000, quantity: 2,
  toppings: [], void_type: null, void_reason: null, voided_at: null, is_gift: false, ...patch,
})
const order = (patch: Partial<SessionOrderRow> = {}): SessionOrderRow => ({
  id: 'o1', status: 'confirmed', created_at: '2026-12-29T09:00:00Z', total_amount: 40000,
  order_source: 'staff', payment_received_at: null, items: [], ...patch,
})

describe('pendingVoid', () => {
  it('DB cũ không trả trường thì null', () => {
    expect(pendingVoid(item())).toBeNull()
  })
  it('chỉ trả yêu cầu đang chờ', () => {
    expect(pendingVoid(item({ void_request: null }))).toBeNull()
    expect(pendingVoid(item({ void_request: request('rejected') }))).toBeNull()
    expect(pendingVoid(item({ void_request: request('pending') }))).toEqual(request('pending'))
  })
})

describe('cutQuantity', () => {
  it('cộng các lần giảm, bỏ qua lần tăng; DB cũ không trả trường thì 0', () => {
    const change = (old_quantity: number, new_quantity: number) => ({ old_quantity, new_quantity, reason: 'x', changed_at: '2026-12-29T10:00:00Z' })
    expect(cutQuantity(item())).toBe(0)
    expect(cutQuantity(item({ qty_changes: [change(5, 3), change(3, 6), change(6, 5)] }))).toBe(3)
  })
})

describe('canRequestVoid', () => {
  it('món bình thường ở lượt đã duyệt thì xin được', () => {
    expect(canRequestVoid(order(), item())).toBe(true)
  })
  it('yêu cầu cũ bị từ chối thì xin lại được', () => {
    expect(canRequestVoid(order(), item({ void_request: request('rejected') }))).toBe(true)
  })
  it.each([
    ['đơn đã thu', order({ payment_received_at: '2026-12-29T10:00:00Z' }), item()],
    ['đơn đã huỷ', order({ status: 'cancelled' }), item()],
    ['lượt chờ thu ngân duyệt', order({ status: 'pending', needs_pos_confirmation: true }), item()],
    ['món đã bỏ', order(), item({ void_type: 'cancelled' })],
    ['món đã mang ra bàn', order(), item({ served_at: '2026-12-30T10:00:00Z' })],
    ['món đã tặng', order(), item({ void_type: 'gift' })],
    ['đang có yêu cầu chờ', order(), item({ void_request: request('pending') })],
  ])('%s thì không', (_name, o, i) => {
    expect(canRequestVoid(o, i)).toBe(false)
  })
})

describe('pendingVoidCount', () => {
  it('đếm món đang chờ duyệt trên mọi bàn', () => {
    const sessions = [
      { orders: [order({ items: [item({ void_request: request('pending') }), item()] })] },
      { orders: [order({ items: [item({ void_request: request('rejected') })] }), order({ items: [item({ void_request: request('pending') })] })] },
    ] as OpenTableSession[]
    expect(pendingVoidCount(sessions)).toBe(2)
    expect(pendingVoidCount([])).toBe(0)
  })
})
