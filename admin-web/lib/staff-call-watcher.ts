import type { createClient } from '@/lib/supabase/client'
import { readServiceRequests } from './pos-browser-reads'
import { watchServiceRequests } from './service-request-queue'
import type { ServiceRequestRow } from './actions/service-requests'

/** Nhịp hỏi dự phòng khi mất tín hiệu trực tiếp. Có tín hiệu thì khách gọi là hiện ngay, không chờ nhịp này. */
export const STAFF_CALL_POLL_MS = 5_000

/**
 * Thanh "Gọi nhân viên" trên điện thoại nhân viên. Đọc THẲNG từ trình duyệt như POS, không qua server action:
 * trước đây mỗi máy 2 giây hỏi một lần và mỗi lần tốn 3 lượt vào cơ sở dữ liệu (kiểm phiên + kiểm vai + đọc),
 * chiếm khoảng một nửa số lượt hỏi của cả hệ thống lúc quán đông (đo 2026-12-28).
 * RPC list_open_service_requests tự kiểm quyền theo quán nên không mở thêm quyền nào.
 */
export function watchStaffCalls({ client, storeId, initial, onRows, onError, onNew }: {
  client: ReturnType<typeof createClient>
  storeId: string
  initial: ServiceRequestRow[] | null
  onRows: (rows: ServiceRequestRow[]) => void
  onError: (error: string | null) => void
  onNew: (rows: ServiceRequestRow[]) => void
}) {
  return watchServiceRequests({
    client, storeId, initial, onRows, onError, onNew,
    load: () => readServiceRequests(client, storeId),
    onConnected: () => {},
    fallbackIntervalMs: STAFF_CALL_POLL_MS,
  })
}
