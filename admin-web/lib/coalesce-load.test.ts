import { describe, expect, it } from 'vitest'
import { coalesceLoad } from './coalesce-load'

/** Mỗi lần load là một lời hứa treo, test tự mở khoá theo thứ tự. */
function setup() {
  const pending: { resolve: () => void; reject: (e: Error) => void }[] = []
  const load = coalesceLoad(() => new Promise<void>((resolve, reject) => { pending.push({ resolve, reject }) }))
  return { load, pending }
}
const tick = () => new Promise((r) => setTimeout(r, 0))
const track = (p: Promise<unknown>) => {
  const state = { done: false }
  void p.then(() => { state.done = true }, () => { state.done = true })
  return state
}

describe('coalesceLoad', () => {
  it('rảnh thì tải ngay', async () => {
    const { load, pending } = setup()
    const first = track(load())
    expect(pending).toHaveLength(1)
    pending[0].resolve()
    await tick()
    expect(first.done).toBe(true)
    void load()
    expect(pending).toHaveLength(2)
  })

  it('gọi lúc đang tải: thêm đúng một lượt sau đó, chỉ xong khi lượt sau xong', async () => {
    const { load, pending } = setup()
    void load()
    const second = track(load())
    const third = track(load())
    expect(pending).toHaveLength(1)
    pending[0].resolve()
    await tick()
    expect(pending).toHaveLength(2)
    expect(second.done).toBe(false)
    expect(third.done).toBe(false)
    pending[1].resolve()
    await tick()
    expect(second.done).toBe(true)
    expect(third.done).toBe(true)
    expect(pending).toHaveLength(2)
  })

  it('gọi lúc lượt bù đang chạy thì xếp thêm một lượt nữa, không chạy chồng', async () => {
    const { load, pending } = setup()
    void load()
    void load()
    pending[0].resolve()
    await tick()
    const late = track(load())
    expect(pending).toHaveLength(2)
    pending[1].resolve()
    await tick()
    expect(pending).toHaveLength(3)
    expect(late.done).toBe(false)
    pending[2].resolve()
    await tick()
    expect(late.done).toBe(true)
  })

  it('lượt đang chạy hỏng: người gọi nhận lỗi, lượt bù vẫn chạy', async () => {
    const { load, pending } = setup()
    const first = expect(load()).rejects.toThrow('rớt mạng')
    const second = track(load())
    pending[0].reject(new Error('rớt mạng'))
    await first
    await tick()
    expect(pending).toHaveLength(2)
    pending[1].resolve()
    await tick()
    expect(second.done).toBe(true)
  })

  it('lượt bù hỏng: người chờ vẫn nhận lỗi, còn chỉ gọi void thì không thành lỗi rơi', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (e: unknown) => { unhandled.push(e) }
    // vitest cũng nghe sự kiện này và đánh đỏ cả lượt chạy: tạm gỡ để tự đếm.
    const others = process.listeners('unhandledRejection')
    process.removeAllListeners('unhandledRejection')
    process.on('unhandledRejection', onUnhandled)
    try {
      const alone = setup()
      void alone.load()
      void alone.load()
      alone.pending[0].resolve()
      await tick()
      alone.pending[1].reject(new Error('rớt mạng'))
      await tick()
      await tick()
      expect(unhandled).toEqual([])

      const awaited = setup()
      void awaited.load()
      const waiting = expect(awaited.load()).rejects.toThrow('rớt mạng')
      awaited.pending[0].resolve()
      await tick()
      awaited.pending[1].reject(new Error('rớt mạng'))
      await waiting
    } finally {
      process.off('unhandledRejection', onUnhandled)
      for (const l of others) process.on('unhandledRejection', l)
    }
  })
})
