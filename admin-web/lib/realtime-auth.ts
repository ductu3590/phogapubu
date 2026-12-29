import type { createClient } from './supabase/client'

type BrowserClient = ReturnType<typeof createClient>

/**
 * Mở kênh `postgres_changes` SAU khi phiên đăng nhập đã gắn vào Realtime. Trả về hàm đóng kênh.
 *
 * supabase-js đọc phiên bất đồng bộ, còn `subscribe()` gửi yêu cầu vào kênh ngay. Kênh đầu tiên sau khi tải trang vì
 * vậy vào bằng vai khách: Postgres từ chối bộ lọc (`invalid column for filter store_id`) nhưng màn hình vẫn báo
 * "đã nối" và không nhận tin nào (gặp 90 lần tối 28/12/2026).
 *
 * `open` chỉ được gọi khi màn còn mở, nên rời màn sớm không để lại kênh thừa. Đọc phiên hỏng thì vẫn mở kênh:
 * supabase-js gắn lại phiên khi có, còn các màn đều có đường tải lại riêng.
 */
export function openAuthedChannel(client: BrowserClient, open: () => ReturnType<BrowserClient['channel']>) {
  let closed = false
  let channel: ReturnType<BrowserClient['channel']> | undefined
  void client.realtime.setAuth().catch(() => {}).then(() => {
    if (!closed) channel = open()
  })
  return () => {
    closed = true
    if (channel) void client.removeChannel(channel)
  }
}
