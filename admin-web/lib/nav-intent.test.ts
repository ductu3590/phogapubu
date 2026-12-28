import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNavIntent, HOVER_MS } from './nav-intent'

describe('createNavIntent — tải sẵn nội dung khi sắp bấm', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  const setup = () => { const seen: boolean[] = []; return { seen, intent: createNavIntent((v) => seen.push(v)) } }

  it('dừng chuột đủ lâu mới tải', () => {
    const { seen, intent } = setup()
    intent.hover()
    vi.advanceTimersByTime(HOVER_MS - 1)
    expect(seen).toEqual([])
    vi.advanceTimersByTime(1)
    expect(seen).toEqual([true])
  })
  it('lướt ngang qua nút → không tải', () => {
    const { seen, intent } = setup()
    intent.hover()
    vi.advanceTimersByTime(HOVER_MS - 10)
    intent.cancel()
    vi.advanceTimersByTime(1_000)
    expect(seen).not.toContain(true)
  })
  it('chạm màn hình → tải ngay, một lần', () => {
    const { seen, intent } = setup()
    intent.hover()
    intent.touch()
    vi.advanceTimersByTime(1_000)
    expect(seen).toEqual([true])
  })
  it('rời nút sau khi đã tải → trả về bình thường', () => {
    const { seen, intent } = setup()
    intent.touch()
    intent.cancel()
    expect(seen).toEqual([true, false])
  })
})
