import type { ServiceRequestRow } from './actions/service-requests'
import type { OpenTableSession } from './actions/table-session'
import { watchRealtime } from './realtime-watch'
import type { createClient } from './supabase/client'

export type ServiceRequestResult =
  | { ok: true; requests: ServiceRequestRow[] }
  | { ok: false; error: string }

// Ưu tiên phiên gốc, không mở nhầm bill khách mới vừa ngồi lại cùng bàn.
export function serviceRequestSession(request: ServiceRequestRow, sessions: OpenTableSession[]) {
  if (request.session_id) return sessions.find(s => s.session_id === request.session_id) ?? null
  return sessions.find(s => s.status === 'open' && s.tables.some(t => t.id === request.table_id)) ?? null
}

export type ServiceRequestLoaderOptions = {
  storeId: string
  load: () => Promise<ServiceRequestResult>
  initial: ServiceRequestRow[] | null
  onRows: (rows: ServiceRequestRow[]) => void
  onError: (error: string | null) => void
  onNew: (rows: ServiceRequestRow[]) => void
}

/** Một lượt tải: đưa thẻ lên màn, kêu chuông cho lượt gọi MỚI (hoặc gọi lại). Trả false khi đọc hỏng. */
export function serviceRequestLoader({ storeId, load, initial, onRows, onError, onNew }: ServiceRequestLoaderOptions) {
  // id → last_ping_at của lần tải trước; null = chưa có snapshot nào nên lần đầu không kêu chuông.
  let known = initial === null ? null : new Map(initial.map(r => [r.id, r.last_ping_at]))

  return async (stopped: () => boolean): Promise<boolean> => {
    try {
      const result = await load()
      if (stopped()) return false
      if (!result.ok) { onError(result.error); return false }
      const rows = result.requests.filter(r => r.store_id === storeId && r.resolved_at === null)
      const fresh = known === null ? [] : rows.filter(r => known!.get(r.id) !== r.last_ping_at)
      known = new Map(rows.map(r => [r.id, r.last_ping_at]))
      onRows(rows)
      onError(null)
      if (fresh.length) onNew(fresh)
      return true
    } catch {
      if (!stopped()) onError('Không tải được yêu cầu gọi nhân viên. Kiểm tra mạng rồi thử lại.')
      return false
    }
  }
}

// Chuông của MÀN BẾP: nghe thẳng bảng service_requests rồi tải lại snapshot. POS và màn nhân viên đã sang lớp đọc mới
// (lib/staff-call-watcher.ts); màn bếp dùng khoá riêng nên chuyển sau (Đợt 2).
export function watchServiceRequests({ client, onConnected, fallbackIntervalMs = 2_000, ...options }: ServiceRequestLoaderOptions & {
  client: ReturnType<typeof createClient>
  onConnected: (connected: boolean) => void
  fallbackIntervalMs?: number
}) {
  return watchRealtime({
    client,
    channel: `call-staff-${options.storeId}`,
    sources: [{ table: 'service_requests', filter: `store_id=eq.${options.storeId}` }],
    load: serviceRequestLoader(options),
    onConnected,
    debounceMs: 150,
    intervalMs: fallbackIntervalMs,
    loadOnStart: true,
  })
}
