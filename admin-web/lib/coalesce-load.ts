/**
 * Gộp các lần gọi tải lại: không bao giờ chạy hai lượt cùng lúc. Gọi lúc đang tải thì xếp đúng MỘT lượt nữa sau đó.
 * Lời hứa trả về chỉ xong khi có một lượt tải BẮT ĐẦU sau lúc gọi đã xong — lượt đang chạy dở có thể đã đọc
 * dữ liệu cũ. (lib/realtime-watch.ts có cùng kiểu gom nhưng không cho người gọi chờ kết quả.)
 */
export function coalesceLoad(load: () => Promise<unknown>): () => Promise<unknown> {
  let running: Promise<void> | null = null
  let next: Promise<unknown> | null = null

  const start = () => {
    const result = load()
    const done = () => { running = null }
    running = result.then(done, done)
    return result
  }

  return () => {
    if (next) return next
    if (!running) return start()
    next = running.then(() => {
      next = null
      return start()
    })
    // Người gọi chỉ `void reload()` thì lượt bù hỏng không được thành lỗi rơi; ai chờ `next` vẫn nhận lỗi.
    next.catch(() => {})
    return next
  }
}
