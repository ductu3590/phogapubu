import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watchStoreChanges, type ChangedKeys, type ChangeTopic } from './store-changes'

type Reply = { data: unknown; error: { code?: string; message: string } | null }
type FakeChannel = {
  name: string
  options: unknown
  open: boolean
  status: (s: string) => void
  send: (payload: unknown) => void
}

const STORE = 'quan-1'
const cursor = (x: number) => ({ x: String(x), at: '2026-12-29T00:00:00Z' })
const ok = (changes: unknown[] = [], x = 1): Reply => ({ data: { cursor: cursor(x), reload: false, changes }, error: null })
const start = (x = 1): Reply => ({ data: { cursor: cursor(x), reload: true }, error: null })
const boom: Reply = { data: null, error: { message: 'canceling statement due to statement timeout' } }

function fakeClient() {
  const channels: FakeChannel[] = []
  const polls: unknown[] = []
  let answer: (cursor: unknown) => Reply | Promise<Reply> = (c) => (c ? ok() : start())
  let closing: Promise<unknown> = Promise.resolve('ok')
  const client = {
    realtime: { setAuth: () => Promise.resolve() },
    rpc: (name: string, args: { p_store_id: string; p_cursor: unknown }) => {
      expect(name).toBe('pos_changes_since')
      expect(args.p_store_id).toBe(STORE)
      polls.push(args.p_cursor)
      return Promise.resolve(answer(args.p_cursor))
    },
    channel: (name: string, options: unknown) => {
      if (channels.some((c) => c.open && c.name === name)) throw new Error(`kênh ${name} còn mở`)
      const handlers: ((m: { payload: unknown }) => void)[] = []
      const listeners: ((s: string) => void)[] = []
      const entry: FakeChannel = {
        name, options, open: true,
        status: (s) => listeners.forEach((l) => l(s)),
        send: (payload) => handlers.forEach((h) => h({ payload })),
      }
      channels.push(entry)
      const api = {
        entry,
        on: (_type: string, _filter: unknown, h: (m: { payload: unknown }) => void) => { handlers.push(h); return api },
        subscribe: (l: (s: string) => void) => { listeners.push(l); return api },
      }
      return api
    },
    // Như realtime-js thật: rời kênh cũng bắn CLOSED vào người nghe của chính kênh đó.
    removeChannel: (api: { entry: FakeChannel }) => closing.then(() => { api.entry.open = false; api.entry.status('CLOSED') }),
  }
  return {
    client: client as never,
    channels,
    polls,
    reply(fn: typeof answer) { answer = fn },
    holdClose(p: Promise<unknown>) { closing = p },
  }
}

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
const target = () => {
  const map = new Map<string, () => void>()
  return { addEventListener: (t: string, l: () => void) => void map.set(t, l), removeEventListener: (t: string) => void map.delete(t), fire: (t: string) => map.get(t)?.() }
}

let stops: (() => void)[] = []
function watch(fake: ReturnType<typeof fakeClient>, options: Partial<Parameters<typeof watchStoreChanges>[0]> = {}) {
  const calls: (ChangedKeys | null)[] = []
  const connected: boolean[] = []
  const w = watchStoreChanges({
    client: fake.client,
    storeId: STORE,
    topics: ['phien', 'so_do'],
    keyed: ['phien'],
    load: async (keys) => { calls.push(keys) },
    onConnected: (v) => connected.push(v),
    eventTarget: target(),
    ...options,
  })
  stops.push(w.dispose)
  return { ...w, calls, connected }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(async () => {
  stops.forEach((s) => s())
  stops = []
  await vi.advanceTimersByTimeAsync(5_000)
  vi.useRealTimers()
})

describe('watchStoreChanges', () => {
  it('lấy con trỏ trước rồi mới tải đầy đủ', async () => {
    const fake = fakeClient()
    let giveCursor!: (r: Reply) => void
    fake.reply(() => new Promise((r) => { giveCursor = r }))
    const w = watch(fake)
    await tick(500)
    expect(w.calls).toEqual([])
    giveCursor(start())
    await tick()
    expect(w.calls).toEqual([null])
  })

  it('nghe đúng một kênh riêng cho nhiều màn cùng quán, chia tin theo chủ đề', async () => {
    const fake = fakeClient()
    const a = watch(fake)
    const b = watch(fake, { topics: ['goi'], keyed: [] })
    await tick()
    expect(fake.channels.map((c) => c.name)).toEqual([`quan:${STORE}`])
    expect(fake.channels[0].options).toMatchObject({ config: { private: true } })
    expect(fake.polls).toHaveLength(1)
    fake.channels[0].send({ i: 1, t: 'goi', k: '0' })
    await tick(150)
    expect(a.calls).toEqual([null])
    expect(b.calls).toEqual([null, null])
  })

  it('gom tin 100ms, tải đúng các khoá vừa đổi, mỗi tin một lần', async () => {
    const fake = fakeClient()
    const w = watch(fake)
    await tick()
    fake.channels[0].send({ i: 1, t: 'phien', k: 'A' })
    fake.channels[0].send({ i: 2, t: 'phien', k: 'B' })
    fake.channels[0].send({ i: 2, t: 'phien', k: 'B' })
    await tick(99)
    expect(w.calls).toHaveLength(1)
    await tick(1)
    expect(w.calls[1]).toEqual({ phien: ['A', 'B'] })
    fake.reply(() => ok([{ i: 1, t: 'phien', k: 'A' }, { i: 2, t: 'phien', k: 'B' }, { i: 3, t: 'phien', k: 'C' }]))
    fake.channels[0].status('SUBSCRIBED')
    await tick(200)
    expect(w.calls[2]).toEqual({ phien: ['C'] })
    expect(w.calls).toHaveLength(3)
  })

  it('chủ đề không đọc riêng được thì tải đầy đủ', async () => {
    const fake = fakeClient()
    const w = watch(fake)
    await tick()
    fake.channels[0].send({ i: 1, t: 'phien', k: 'A' })
    fake.channels[0].send({ i: 2, t: 'so_do', k: '0' })
    await tick(100)
    expect(w.calls).toEqual([null, null])
  })

  it('đọc hỏng thì khoá vừa đổi không mất, thử lại thưa dần và gộp với tin tới sau', async () => {
    const fake = fakeClient()
    const calls: (ChangedKeys | null)[] = []
    let fail = false
    watch(fake, { load: async (keys) => { calls.push(keys); return !fail } })
    await tick()
    fail = true
    fake.channels[0].send({ i: 1, t: 'phien', k: 'A' })
    await tick(100)
    expect(calls).toHaveLength(2)
    fake.channels[0].send({ i: 2, t: 'phien', k: 'B' }) // không được chen ngang lúc đang chờ thử lại
    await tick(2_800)
    expect(calls).toHaveLength(2)
    await tick(200)
    expect(calls[2]).toEqual({ phien: ['A', 'B'] })
    await tick(5_900)
    expect(calls).toHaveLength(3)
    fail = false
    await tick(100)
    expect(calls).toHaveLength(4)
    await tick(10_000)
    expect(calls).toHaveLength(4)
  })

  it('lượt đọc quá 20 giây bị bỏ: kết quả về trễ không được áp, và có lượt đọc lại', async () => {
    const fake = fakeClient()
    const stales: (() => boolean)[] = []
    watch(fake, { load: (_k, stale) => { stales.push(stale); return new Promise(() => {}) } })
    await tick()
    expect(stales[0]()).toBe(false)
    await tick(20_000)
    expect(stales[0]()).toBe(true)
    await tick(3_000)
    expect(stales).toHaveLength(2)
    expect(stales[1]()).toBe(false)
  })

  it('chỉ một lượt đọc chạy tại một thời điểm', async () => {
    const fake = fakeClient()
    let running = 0
    let most = 0
    let total = 0
    watch(fake, { load: async () => { total += 1; most = Math.max(most, ++running); await new Promise((r) => setTimeout(r, 1_000)); running -= 1 } })
    await tick()
    for (let i = 1; i <= 20; i += 1) { fake.channels[0].send({ i, t: 'phien', k: `P${i}` }); await tick(120) }
    await tick(5_000)
    expect(most).toBe(1)
    expect(total).toBeLessThan(6)
  })

  it('refresh() chạy ngay và chỉ xong khi có lượt đọc BẮT ĐẦU sau lúc gọi', async () => {
    const fake = fakeClient()
    const release: (() => void)[] = []
    const w = watch(fake, { load: () => new Promise<void>((r) => { release.push(r) }) })
    await tick()
    let done = false
    void w.refresh().then(() => { done = true })
    await tick()
    release[0]()
    await tick()
    expect(done).toBe(false)
    expect(release).toHaveLength(2)
    release[1]()
    await tick()
    expect(done).toBe(true)
  })

  it('hỏi bù mỗi 15 giây khi kênh nối, 3 giây khi mất kênh', async () => {
    const fake = fakeClient()
    const w = watch(fake)
    await tick()
    fake.channels[0].status('SUBSCRIBED')
    await tick()
    expect(w.connected.at(-1)).toBe(true)
    let n = fake.polls.length
    await tick(60_000)
    expect(fake.polls.length - n).toBe(4)
    fake.channels[0].status('CHANNEL_ERROR')
    await tick()
    expect(w.connected.at(-1)).toBe(false)
    n = fake.polls.length
    await tick(30_000)
    expect(fake.polls.length - n).toBeGreaterThanOrEqual(9)
    expect(fake.polls.length - n).toBeLessThanOrEqual(11)
  })

  it('cơ sở dữ liệu kẹt: hỏi thưa dần, không chồng lượt, báo mất kết nối dù kênh còn nối; khoẻ lại thì báo lại', async () => {
    const fake = fakeClient()
    const w = watch(fake)
    await tick()
    fake.channels[0].status('SUBSCRIBED')
    await tick()
    fake.reply(() => new Promise(() => {}))
    const n = fake.polls.length
    await tick(120_000)
    expect(w.connected.at(-1)).toBe(false)
    expect(fake.polls.length - n).toBeLessThanOrEqual(8)
    expect(w.calls).toHaveLength(1)
    fake.reply(() => ok())
    await tick(25_000)
    expect(w.connected.at(-1)).toBe(true)
  })

  it('không lấy được con trỏ ngay lần đầu thì vẫn tải để màn báo lỗi, có con trỏ rồi tải lại', async () => {
    const fake = fakeClient()
    fake.reply(() => boom)
    const w = watch(fake)
    await tick()
    expect(w.calls).toEqual([null])
    fake.reply((c) => (c ? ok() : start()))
    await tick(3_000)
    expect(w.calls).toEqual([null, null])
  })

  it('máy chủ bảo tải lại (con trỏ quá cũ) thì mọi màn tải đầy đủ', async () => {
    const fake = fakeClient()
    const w = watch(fake)
    const page = watch(fake, { topics: ['thuc_don'], keyed: [], loadOnStart: false, everyMs: null })
    await tick()
    expect(page.calls).toEqual([])
    fake.reply(() => start(9))
    fake.channels[0].status('SUBSCRIBED')
    await tick(200)
    expect(w.calls).toEqual([null, null])
    expect(page.calls).toEqual([null])
  })

  it('máy chủ chưa có hàm mới thì tải đầy đủ mỗi 10 giây', async () => {
    const fake = fakeClient()
    fake.reply(() => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }))
    const w = watch(fake)
    await tick()
    expect(w.calls).toHaveLength(1)
    await tick(30_500)
    expect(w.calls).toHaveLength(4)
  })

  it('lưới an toàn: tải đầy đủ mỗi 5 phút, hoặc theo nhịp riêng của màn', async () => {
    const fake = fakeClient()
    const slow = watch(fake)
    const minute = watch(fake, { topics: ['dat_ban'], keyed: [], everyMs: 60_000 })
    await tick(5 * 60_000 + 200)
    expect(slow.calls).toEqual([null, null])
    expect(minute.calls).toHaveLength(6)
  })

  it('mở lại máy, có mạng lại thì hỏi ngay', async () => {
    const fake = fakeClient()
    const events = target()
    watch(fake, { eventTarget: events })
    await tick()
    const n = fake.polls.length
    events.fire('online')
    events.fire('focus')
    await tick()
    expect(fake.polls.length - n).toBe(1)
  })

  it('rời màn rồi vào lại ngay thì dùng tiếp kênh cũ', async () => {
    const fake = fakeClient()
    watch(fake).dispose()
    const again = watch(fake)
    await tick()
    expect(fake.channels).toHaveLength(1)
    expect(again.calls).toEqual([null])
  })

  it('vào lại khi kênh cũ đang đóng thì chờ đóng xong mới mở kênh cùng tên', async () => {
    const fake = fakeClient()
    const first = watch(fake)
    await tick()
    let closed!: () => void
    fake.holdClose(new Promise<void>((r) => { closed = r }))
    first.dispose()
    await tick(1_500)
    const again = watch(fake)
    await tick()
    expect(fake.channels).toHaveLength(1)
    closed()
    await tick()
    expect(fake.channels).toHaveLength(2)
    expect(again.calls).toEqual([null])
  })

  it('kênh bị máy chủ đóng hẳn thì tự mở lại', async () => {
    const fake = fakeClient()
    watch(fake)
    await tick()
    fake.channels[0].status('SUBSCRIBED')
    fake.channels[0].status('CLOSED')
    await tick(6_000)
    expect(fake.channels.filter((c) => c.open)).toHaveLength(1)
    expect(fake.channels).toHaveLength(2)
  })

  it('kênh bị đóng một lần thì chỉ mở lại một lần, tiếng CLOSED của kênh cũ không kéo sập kênh mới', async () => {
    const fake = fakeClient()
    const { connected } = watch(fake)
    await tick()
    fake.channels[0].status('SUBSCRIBED')
    fake.channels[0].status('CLOSED')
    await tick(5_000)
    fake.channels[1].status('SUBSCRIBED')
    await tick(60_000)
    expect(fake.channels).toHaveLength(2)
    expect(fake.channels[1].open).toBe(true)
    expect(connected.at(-1)).toBe(true)
  })

  it('rời màn thì thôi tải, thôi hỏi, đóng kênh, và refresh() đang chờ được trả', async () => {
    const fake = fakeClient()
    const w = watch(fake, { load: () => new Promise(() => {}) })
    await tick()
    let done = false
    void w.refresh().then(() => { done = true })
    w.dispose()
    await tick(2_000)
    expect(done).toBe(true)
    expect(fake.channels[0].open).toBe(false)
    const n = fake.polls.length
    await tick(120_000)
    expect(fake.polls).toHaveLength(n)
  })

  it('bỏ qua tin sai hình', async () => {
    const fake = fakeClient()
    const w = watch(fake)
    await tick()
    for (const bad of [null, 'x', {}, { i: 'a', t: 'phien', k: 'A' }, { i: 5, t: 'la' as ChangeTopic, k: 'A' }]) fake.channels[0].send(bad)
    await tick(200)
    expect(w.calls).toEqual([null])
  })
})
