import { describe, expect, it } from 'vitest'
import type { OpenTableSession } from './actions/table-session'
import type { ReservationRow } from './actions/reservations'
import type { GridContext } from './pos-floor-grid'
import type { TrayAssignment } from './tray-colors'
import { gridTileAction, gridTileView, walkInTableIds } from './pos-grid-tile'

const NOW = new Date('2026-11-17T12:30:00Z').getTime() // 19:30 giờ VN
const sess = (o: Record<string, unknown> = {}) => ({
  session_id: 's1', status: 'open', total: 450000, opened_at: '2026-11-17T12:00:00Z',
  needs_review: false, orders: [{ status: 'confirmed', order_source: 'customer', needs_pos_confirmation: false }],
  ...o,
}) as unknown as OpenTableSession
const held = (id: string, arrival: string) => ({
  reservationId: id, status: 'confirmed', sessionId: null, arrivalAt: arrival, planningHoldMinutes: 120, tableIds: ['t1'], customerName: 'Anh Nam', partySize: 6,
}) as unknown as ReservationRow
const empty: GridContext = { sessionByTable: new Map(), heldByTable: new Map(), bookedByTable: new Map() }
const base = { trays: new Map<string, TrayAssignment>(), callingSessionIds: new Set<string>(), now: NOW }

describe('gridTileView', () => {
  it('bàn trống: visual free, không tiền, không giờ', () => {
    const v = gridTileView('t1', { ...empty, ...base })
    expect(v).toEqual({ visual: 'free', money: null, seated: null, trayIndex: null, pending: 0, heldAt: null, guest: null, note: null, calling: false })
  })
  it('bàn đã đặt cho tối nay, chưa tới khung giữ: đã đổi màu, có giờ + tên khách; bấm ra khung khách đặt, không mở gọi món', () => {
    const later = { ...empty, bookedByTable: new Map([['t1', held('r1', '2026-11-17T15:00:00Z')]]) }
    expect(gridTileView('t1', { ...later, ...base })).toMatchObject({ visual: 'booked', heldAt: '22:00', guest: { name: 'Anh Nam', count: 6 } })
    expect(gridTileAction('t1', { ctx: later, mode: 'normal', mergeMode: false, freeMerge: false, modifier: false, reservationBlocked: false }))
      .toEqual({ kind: 'reservation', reservationId: 'r1' })
  })
  it('bàn nhận được khách lẻ trước giờ hẹn: bỏ bàn đang ngồi, đã vào khung giữ, hoặc có khách khác đến sớm hơn', () => {
    const r = { ...held('r1', '2026-11-17T15:00:00Z'), tableIds: ['t1', 't2', 't3', 't4'] } as ReservationRow
    const earlier = held('r0', '2026-11-17T14:00:00Z')
    const ctx: GridContext = {
      sessionByTable: new Map([['t2', sess()]]),
      heldByTable: new Map([['t3', earlier]]),
      bookedByTable: new Map([['t1', r], ['t2', r], ['t3', earlier], ['t4', earlier]]),
    }
    expect(walkInTableIds(r, ctx)).toEqual(['t1'])
    expect(walkInTableIds(r, { ...empty, heldByTable: new Map([['t1', r]]), bookedByTable: new Map([['t1', r]]) })).toEqual([])
  })
  it('bàn đang giữ: visual booked, heldAt "19:30"', () => {
    const v = gridTileView('t1', { ...empty, ...base, bookedByTable: new Map([['t1', held('r1', '2026-11-17T12:30:00Z')]]) })
    expect(v.visual).toBe('booked')
    expect(v.heldAt).toBe('19:30')
    expect(v.money).toBeNull()
  })
  it('bàn có phiên: money, seated, trayIndex, calling', () => {
    const s = sess()
    const trays = new Map([['s1', { color: {}, index: 2 } as unknown as TrayAssignment]])
    const v = gridTileView('t1', {
      sessionByTable: new Map([['t1', s]]), heldByTable: new Map(), bookedByTable: new Map([['t1', held('r1', '2026-11-17T12:30:00Z')]]),
      trays, callingSessionIds: new Set(['s1']), now: NOW,
    })
    expect(v).toMatchObject({ visual: 'serving', money: 450000, seated: "30'", trayIndex: 2, calling: true, heldAt: null, guest: null })
  })
  it('khách đặt vừa đến, chưa gọi món: đang phục vụ, có tên + số khách của phiên', () => {
    const s = sess({ orders: [], total: 0, guest_name: 'Anh Long', party_size: 8 })
    const v = gridTileView('t1', { ...empty, ...base, sessionByTable: new Map([['t1', s]]) })
    expect(v).toMatchObject({ visual: 'serving', money: 0, guest: { name: 'Anh Long', count: 8 }, heldAt: null })
  })
  it('ghi chú của phiên: cắt khoảng trắng; không có, chỉ khoảng trắng, hoặc DB cũ thiếu trường thì null', () => {
    const noteOf = (o: Record<string, unknown>) => gridTileView('t1', { ...empty, ...base, sessionByTable: new Map([['t1', sess(o)]]) }).note
    expect(noteOf({ note: ' Sinh nhật ' })).toBe('Sinh nhật')
    expect(noteOf({ note: '  ' })).toBeNull()
    expect(noteOf({ note: null })).toBeNull()
    expect(noteOf({})).toBeNull()
  })
  it('mâm hai bàn: cả hai ô cùng money/seated/trayIndex', () => {
    const s = sess()
    const trays = new Map([['s1', { color: {}, index: 1 } as unknown as TrayAssignment]])
    const c = { sessionByTable: new Map([['t1', s], ['t2', s]]), heldByTable: new Map(), bookedByTable: new Map(), trays, callingSessionIds: new Set<string>(), now: NOW }
    const a = gridTileView('t1', c), b = gridTileView('t2', c)
    expect(a).toEqual(b)
    expect(a.money).toBe(450000)
    expect(a.trayIndex).toBe(1)
  })
  it('chờ duyệt: pending = pendingCount(session), visual pending', () => {
    const s = sess({ orders: [{ status: 'pending', order_source: 'customer' }, { status: 'pending', order_source: 'customer' }] })
    const v = gridTileView('t1', { ...empty, ...base, sessionByTable: new Map([['t1', s]]) })
    expect(v.pending).toBe(2)
    expect(v.visual).toBe('pending')
  })
})

describe('gridTileAction', () => {
  const inp = { mode: 'normal' as const, mergeMode: false, freeMerge: false, modifier: false, reservationBlocked: false }
  it('normal: có phiên → session (additive = modifier || mergeMode)', () => {
    const ctx = { ...empty, sessionByTable: new Map([['t1', sess()]]) }
    expect(gridTileAction('t1', { ctx, ...inp })).toEqual({ kind: 'session', sessionId: 's1', additive: false })
    expect(gridTileAction('t1', { ctx, ...inp, modifier: true })).toMatchObject({ additive: true })
    expect(gridTileAction('t1', { ctx, ...inp, mergeMode: true })).toMatchObject({ additive: true })
  })
  it('normal: bàn đang giữ → reservation với id đặt bàn sớm nhất', () => {
    const ctx = { ...empty, heldByTable: new Map([['t1', held('r-early', '2026-11-17T12:30:00Z')]]) }
    expect(gridTileAction('t1', { ctx, ...inp })).toEqual({ kind: 'reservation', reservationId: 'r-early' })
  })
  it('mergeMode + bàn đang giữ → none', () => {
    const ctx = { ...empty, heldByTable: new Map([['t1', held('r1', '2026-11-17T12:30:00Z')]]) }
    expect(gridTileAction('t1', { ctx, ...inp, mergeMode: true })).toEqual({ kind: 'none' })
  })
  it('bàn trống thường → order-free; mergeMode + bàn trống → none', () => {
    expect(gridTileAction('t1', { ctx: empty, ...inp })).toEqual({ kind: 'order-free', tableId: 't1' })
    expect(gridTileAction('t1', { ctx: empty, ...inp, mergeMode: true })).toEqual({ kind: 'none' })
  })
  it('bàn trống + Ctrl → vào chế độ ghép bàn trống', () => {
    expect(gridTileAction('t1', { ctx: empty, ...inp, modifier: true })).toEqual({ kind: 'pick-free', tableId: 't1', enterFreeMerge: true })
  })
  it('freeMerge: bàn trống → pick-free (không vào lại); có phiên / đang giữ → none', () => {
    const f = { ...inp, freeMerge: true }
    expect(gridTileAction('t1', { ctx: empty, ...f })).toEqual({ kind: 'pick-free', tableId: 't1', enterFreeMerge: false })
    expect(gridTileAction('t1', { ctx: { ...empty, sessionByTable: new Map([['t1', sess()]]) }, ...f })).toEqual({ kind: 'none' })
    expect(gridTileAction('t1', { ctx: { ...empty, heldByTable: new Map([['t1', held('r1', '2026-11-17T12:30:00Z')]]) }, ...f })).toEqual({ kind: 'none' })
  })
  it('reservation mode: có phiên hoặc reservationBlocked → none; còn lại → reservation-pick', () => {
    const r = { ...inp, mode: 'reservation' as const }
    expect(gridTileAction('t1', { ctx: { ...empty, sessionByTable: new Map([['t1', sess()]]) }, ...r })).toEqual({ kind: 'none' })
    expect(gridTileAction('t1', { ctx: empty, ...r, reservationBlocked: true })).toEqual({ kind: 'none' })
    expect(gridTileAction('t1', { ctx: empty, ...r })).toEqual({ kind: 'reservation-pick', tableId: 't1' })
  })
})
