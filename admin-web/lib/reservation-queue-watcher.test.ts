import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReservationRow } from './actions/reservations'
import { watchReservationQueue } from './reservation-queue-watcher'
import { fakeChangesClient } from './testing/fake-changes-client'

const row = (id: string, store = 'store-1') => ({ reservation_id: id, store_id: store, status: 'confirmed', customer_name: 'Nguyễn Văn A' })
const range = () => ({ recentSince: new Date(Date.now()).toISOString(), futureUntil: 'mai' })

describe('hàng đợi đặt bàn', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(async () => { await vi.advanceTimersByTimeAsync(5_000); vi.useRealTimers() })

  async function setup(answer: () => { data: unknown; error: { message: string } | null }) {
    const fake = fakeChangesClient({ list_reservation_queue: answer })
    const onRows = vi.fn<(rows: ReservationRow[]) => void>()
    const onError = vi.fn()
    const onConnected = vi.fn()
    const watcher = watchReservationQueue({ client: fake.client, storeId: 'store-1', range, onRows, onError, onConnected })
    await vi.advanceTimersByTimeAsync(0)
    return { ...fake, watcher, onRows, onError, onConnected, ids: () => onRows.mock.lastCall![0].map((r) => r.reservationId) }
  }

  it('đặt bàn đổi hoặc bàn đổi tên thì đọc lại; bill đổi thì không', async () => {
    let rows = [row('a')]
    const s = await setup(() => ({ data: rows, error: null }))
    expect(s.ids()).toEqual(['a'])
    rows = [row('a'), row('b')]
    s.change('dat_ban')
    await vi.advanceTimersByTimeAsync(100)
    expect(s.ids()).toEqual(['a', 'b'])
    s.change('phien', 'x')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(s.calls('list_reservation_queue')).toHaveLength(2)
    s.change('so_do')
    await vi.advanceTimersByTimeAsync(100)
    expect(s.calls('list_reservation_queue')).toHaveLength(3)
    s.watcher.dispose()
  })

  it('không ai sửa gì vẫn đọc lại mỗi phút, khoảng ngày trôi theo giờ', async () => {
    const s = await setup(() => ({ data: [], error: null }))
    await vi.advanceTimersByTimeAsync(180_500)
    const asked = s.calls('list_reservation_queue').map((a) => a.p_recent_since)
    expect(asked).toHaveLength(4)
    expect(new Set(asked).size).toBe(4)
    s.watcher.dispose()
  })

  it('bỏ dòng của quán khác', async () => {
    const s = await setup(() => ({ data: [row('a'), row('la', 'store-2')], error: null }))
    expect(s.ids()).toEqual(['a'])
    s.watcher.dispose()
  })

  it('đọc hỏng thì báo lỗi, giữ hàng đợi cũ, rồi tự đọc lại', async () => {
    let broken = false
    const s = await setup(() => broken ? { data: null, error: { message: 'kẹt' } } : { data: [row('a')], error: null })
    broken = true
    s.change('dat_ban')
    await vi.advanceTimersByTimeAsync(100)
    expect(s.onError).toHaveBeenLastCalledWith('kẹt')
    expect(s.onRows).toHaveBeenCalledTimes(1)
    broken = false
    await vi.advanceTimersByTimeAsync(3_000)
    expect(s.onError).toHaveBeenLastCalledWith(null)
    expect(s.onRows).toHaveBeenCalledTimes(2)
    s.watcher.dispose()
  })

  it('báo tình trạng kết nối', async () => {
    const s = await setup(() => ({ data: [], error: null }))
    s.status('SUBSCRIBED')
    expect(s.onConnected).toHaveBeenLastCalledWith(true)
    s.status('CHANNEL_ERROR')
    expect(s.onConnected).toHaveBeenLastCalledWith(false)
    s.watcher.dispose()
  })
})
