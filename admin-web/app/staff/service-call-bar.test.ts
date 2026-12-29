import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Trang tự làm mới (đổi thực đơn) đưa danh sách gọi MỚI xuống qua props. Bộ nghe mà dựng lại theo props thì lấy luôn lượt vừa
// gọi làm mốc "đã biết" → không kêu chuông.
describe('chuông không dựng lại theo props', () => {
  it.each(['./service-call-bar.tsx', '../admin/pos/use-service-requests.ts'])('%s', (file) => {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8')
    expect(source).toContain('}, [storeId, baseline])')
    expect(source).not.toMatch(/\}, \[[^\]]*initialRequests/)
  })
})
