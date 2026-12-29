import type { ReservationQueueRange, ReservationRow } from './actions/reservations'
import { readReservationQueue } from './pos-browser-reads'
import type { WatchEventTarget } from './realtime-watch'
import { watchStoreChanges } from './store-changes'
import type { createClient } from './supabase/client'

/** Khách "sắp đến", "trễ hẹn" đổi theo GIỜ dù không ai sửa gì → vẫn đọc lại mỗi phút. */
export const RESERVATION_RELOAD_MS = 60_000

// Hàng đợi đặt bàn (POS + trang Đặt bàn): đặt bàn đổi thì đọc lại cả hàng đợi.
export function watchReservationQueue({ client, storeId, range, onRows, onError, onConnected, eventTarget }: {
  client: ReturnType<typeof createClient>
  storeId: string
  /** Tính lại ở mỗi lượt đọc: khoảng ngày trôi theo giờ hiện tại. */
  range: () => ReservationQueueRange
  onRows: (rows: ReservationRow[]) => void
  onError: (error: string | null) => void
  onConnected?: (connected: boolean) => void
  eventTarget?: WatchEventTarget
}) {
  return watchStoreChanges({
    client,
    storeId,
    topics: ['dat_ban', 'so_do'], // so_do: tên bàn đã gán
    everyMs: RESERVATION_RELOAD_MS,
    onConnected,
    eventTarget,
    load: async (_keys, stale) => {
      try {
        const result = await readReservationQueue(client, storeId, range())
        if (stale()) return
        if (!result.ok) {
          onError(result.error)
          return false
        }
        onRows(result.reservations.filter((reservation) => reservation.storeId === storeId))
        onError(null)
      } catch {
        if (!stale()) onError('Không tải được hàng đợi đặt bàn. Kiểm tra mạng rồi thử lại.')
        return false
      }
    },
  })
}
