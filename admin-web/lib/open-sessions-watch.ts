import type { OpenTableSession } from '@/lib/actions/table-session'
import { readOpenSessions, readOpenSessionsPart } from './pos-browser-reads'
import { watchStoreChanges } from './store-changes'
import type { createClient } from './supabase/client'

/** Thay các phiên `ids` bằng bản vừa đọc. Phiên được hỏi mà không trả về là đã đóng. Thứ tự như server: giờ mở bàn. */
export function mergeSessions(current: OpenTableSession[], ids: string[], rows: OpenTableSession[]): OpenTableSession[] {
  const asked = new Set(ids)
  const fresh = new Map(rows.map((s) => [s.session_id, s]))
  // Thay tại chỗ: hai bàn mở cùng lúc thì thẻ vừa đọc lại không nhảy xuống dưới, nhân viên khỏi bấm nhầm bàn.
  const kept = current.flatMap((s) => {
    if (!asked.has(s.session_id)) return [s]
    const next = fresh.get(s.session_id)
    fresh.delete(s.session_id)
    return next ? [next] : []
  })
  return [...kept, ...fresh.values()]
    .sort((a, b) => (a.opened_at < b.opened_at ? -1 : a.opened_at > b.opened_at ? 1 : 0))
}

/**
 * Danh sách bill đang mở của quán, luôn khớp server: bill nào đổi thì đọc lại bill đó (POS, màn Bàn, màn Đặt món).
 * KHÔNG cộng dồn tại chỗ: tổng tiền chỉ lấy từ server. Đọc hỏng thì giữ danh sách cũ và báo qua `onError`.
 */
export function watchOpenSessions({ client, storeId, initial, onSessions, onError, onConnected }: {
  client: ReturnType<typeof createClient>
  storeId: string
  initial: OpenTableSession[]
  onSessions: (sessions: OpenTableSession[]) => void
  onError: (error: string | null) => void
  onConnected?: (connected: boolean) => void
}) {
  let current = initial
  let idleTimeout: number | null = initial[0]?.idle_timeout_minutes ?? null

  return watchStoreChanges({
    client,
    storeId,
    // so_do: tên bàn, khu, hạn chờ của phiên đều nằm trong bill.
    topics: ['phien', 'so_do'],
    keyed: ['phien'],
    onConnected,
    load: async (keys, stale) => {
      let ids = keys?.phien
      let result = ids ? await readOpenSessionsPart(client, storeId, ids, idleTimeout) : await readOpenSessions(client, storeId)
      if (!result.ok && result.missing) {
        ids = undefined
        result = await readOpenSessions(client, storeId)
      }
      if (stale()) return
      if (!result.ok) {
        onError(result.error)
        return false
      }
      if (!ids) idleTimeout = result.idleTimeoutMinutes
      current = ids ? mergeSessions(current, ids, result.sessions) : result.sessions
      onSessions(current)
      onError(null)
    },
  })
}
