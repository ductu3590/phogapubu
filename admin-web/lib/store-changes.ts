import { openAuthedChannel } from './realtime-auth'
import type { WatchEventTarget } from './realtime-watch'
import type { createClient } from './supabase/client'

// Lớp đọc mới của POS + màn nhân viên (mig 170–171, docs/superpowers/specs/2026-12-29-lop-doc-moi-design.md).
//
// Cơ sở dữ liệu tự báo "quán này vừa đổi cái gì" qua kênh riêng `quan:<store_id>`; màn hình chỉ đọc lại phần đó.
// Tin chỉ nói CÁI GÌ đổi, không mang dữ liệu: dữ liệu luôn đọc lại từ RPC nên không bao giờ hiện số cũ hay số đoán.
// Tin có thể rơi (rớt mạng, máy ngủ) nên mỗi tab còn hỏi bù `pos_changes_since` theo con trỏ.
//
// Mỗi tab chỉ có MỘT kênh và MỘT nhịp hỏi bù cho mỗi quán, bao nhiêu màn đăng ký cũng vậy.

type BrowserClient = ReturnType<typeof createClient>

const TOPICS = ['phien', 'don', 'goi', 'dat_ban', 'dat_mon', 'ca', 'in', 'thuc_don', 'so_do'] as const
/** phien = bill của một phiên bàn; don = đơn không gắn phiên; còn lại xem đầu mig 170. */
export type ChangeTopic = (typeof TOPICS)[number]
export type ChangedKeys = Partial<Record<ChangeTopic, string[]>>

type Change = { i: number; t: ChangeTopic; k: string }
/** Trả lời của pos_changes_since. */
type ChangesReply = { cursor: unknown; reload?: boolean; changes?: unknown[] }

const GATHER_MS = 100
const POLL_CONNECTED_MS = 15_000
const POLL_DISCONNECTED_MS = 3_000
/** Máy chủ chưa có hàm mới (web lên trước migration): tải đầy đủ theo nhịp này. */
const POLL_NO_RPC_MS = 10_000
const POLL_TIMEOUT_MS = 10_000
const LOAD_TIMEOUT_MS = 20_000
const FULL_RELOAD_MS = 5 * 60_000
const REOPEN_CHANNEL_MS = 5_000
/** Chuyển trang gỡ màn cũ rồi dựng màn mới trong cùng nhịp: giữ kênh thêm chút để dùng tiếp. */
const LINGER_MS = 1_000
const MAX_SEEN = 2_000

/** 3, 6, 12, 15, 15… giây: cơ sở dữ liệu đang kẹt thì càng hỏng càng hỏi thưa. */
const backoff = (failures: number) => Math.min(POLL_DISCONNECTED_MS * 2 ** (failures - 1), POLL_CONNECTED_MS)

const TIMED_OUT = Symbol('timed out')
function withTimeout<T>(work: PromiseLike<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(TIMED_OUT), ms)
    work.then((v) => { clearTimeout(timer); resolve(v) }, (e) => { clearTimeout(timer); reject(e) })
  })
}

function parseChange(value: unknown): Change | null {
  if (!value || typeof value !== 'object') return null
  const { i, t, k } = value as Record<string, unknown>
  if (typeof i !== 'number' || typeof k !== 'string' || !TOPICS.includes(t as ChangeTopic)) return null
  return { i, t: t as ChangeTopic, k }
}

// ---------------------------------------------------------------------------------------------------
// Một màn đăng ký nghe: một hàng chạy tuần tự, việc chưa làm được thì giữ lại.
// ---------------------------------------------------------------------------------------------------
type LoaderOptions = {
  topics: readonly ChangeTopic[]
  keyed: readonly ChangeTopic[]
  load: (keys: ChangedKeys | null, stale: () => boolean) => Promise<boolean | void>
}

class Loader {
  private full = false
  private keys = new Map<ChangeTopic, Set<string>>()
  private running = false
  private failures = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private waiting: (() => void)[] = []
  private stopped = false

  constructor(private readonly options: LoaderOptions) {}

  take(change: Change) {
    if (!this.options.topics.includes(change.t)) return
    if (this.options.keyed.includes(change.t)) {
      const keys = this.keys.get(change.t) ?? new Set()
      this.keys.set(change.t, keys.add(change.k))
    } else {
      this.full = true
    }
    this.schedule(GATHER_MS)
  }

  loadAll(delay = 0) {
    this.full = true
    this.schedule(delay)
  }

  refresh() {
    if (this.stopped) return Promise.resolve()
    return new Promise<void>((resolve) => {
      this.waiting.push(resolve)
      this.full = true
      clearTimeout(this.timer)
      this.timer = undefined
      void this.run()
    })
  }

  stop() {
    this.stopped = true
    clearTimeout(this.timer)
    this.waiting.splice(0).forEach((done) => done())
  }

  /** Đã có lượt hẹn (kể cả lượt thử lại sau khi hỏng) thì tin mới đi chung lượt đó, không chen ngang. */
  private schedule(delay: number) {
    if (this.stopped || this.running || this.timer !== undefined) return
    if (delay <= 0) { void this.run(); return }
    this.timer = setTimeout(() => { this.timer = undefined; void this.run() }, delay)
  }

  private async run() {
    if (this.stopped || this.running) return
    this.running = true
    const full = this.full
    const taken = this.keys
    const waiting = this.waiting
    this.full = false
    this.keys = new Map()
    this.waiting = []

    let expired = false
    let ok = false
    try {
      const keys = full ? null : Object.fromEntries([...taken].map(([t, k]) => [t, [...k]])) as ChangedKeys
      const result = await withTimeout(this.options.load(keys, () => expired || this.stopped), LOAD_TIMEOUT_MS)
      ok = result !== TIMED_OUT && result !== false
    } catch {
      // Màn tự báo lỗi của mình; ở đây chỉ cần biết là hỏng để đọc lại.
    }
    expired = true
    this.running = false
    waiting.forEach((done) => done())
    if (this.stopped) return

    if (ok) {
      this.failures = 0
    } else {
      this.failures += 1
      if (full) this.full = true
      for (const [topic, keys] of taken) this.keys.set(topic, new Set([...keys, ...(this.keys.get(topic) ?? [])]))
    }
    if (this.waiting.length) void this.run()
    else if (this.full || this.keys.size) this.schedule(ok ? GATHER_MS : backoff(this.failures))
  }
}

// ---------------------------------------------------------------------------------------------------
// Một quán trong một tab: một kênh, một con trỏ, một nhịp hỏi bù.
// ---------------------------------------------------------------------------------------------------
type Member = { loader: Loader; loadOnStart: boolean; onConnected?: (connected: boolean) => void }

class Hub {
  readonly members = new Set<Member>()
  private cursor: unknown = null
  private seen = new Set<number>()
  private subscribed: boolean | null = null
  private pollFailures = 0
  private noRpc = false
  /** Đã qua lượt hỏi đầu: màn vào sau tải ngay, không chờ con trỏ. */
  private started = false
  private polling = false
  private pollTimer: ReturnType<typeof setTimeout> | undefined
  private reopenTimer: ReturnType<typeof setTimeout> | undefined
  private lingerTimer: ReturnType<typeof setTimeout> | undefined
  private told: boolean | null = null
  private closeChannel: (() => Promise<void>) | undefined
  /** Số của kênh đang dùng. Rời kênh cũng bắn CLOSED, nên tiếng của kênh cũ phải bỏ qua, không thì mở lại mãi. */
  private channelNo = 0
  private stopped = false

  constructor(
    private readonly client: BrowserClient,
    private readonly storeId: string,
    /** Kênh cùng tên của lần trước còn đang đóng. */
    ready: Promise<unknown>,
    private readonly onEmpty: (closed: Promise<unknown>) => void,
  ) {
    void ready.then(() => { if (!this.stopped) this.openChannel() })
    void this.poll()
  }

  join(member: Member) {
    clearTimeout(this.lingerTimer)
    this.members.add(member)
    if (this.told !== null) member.onConnected?.(this.told)
    if (this.started && member.loadOnStart) member.loader.loadAll()
  }

  leave(member: Member) {
    if (!this.members.delete(member)) return
    member.loader.stop()
    if (this.members.size) return
    this.lingerTimer = setTimeout(() => {
      this.stopped = true
      clearTimeout(this.pollTimer)
      clearTimeout(this.reopenTimer)
      this.onEmpty(this.closeChannel?.().catch(() => {}) ?? Promise.resolve())
    }, LINGER_MS)
  }

  wake() {
    void this.poll()
  }

  private openChannel() {
    const no = ++this.channelNo
    this.closeChannel = openAuthedChannel(this.client, () => this.client
      .channel(`quan:${this.storeId}`, { config: { private: true } })
      .on('broadcast', { event: 'doi' }, ({ payload }) => this.take(parseChange(payload)))
      .subscribe((status) => {
        if (this.stopped || no !== this.channelNo) return
        this.subscribed = status === 'SUBSCRIBED'
        this.tellConnected()
        if (this.subscribed) void this.poll() // có thể đã lỡ tin lúc mất kênh
        else this.schedulePoll()
        // CHANNEL_ERROR / TIMED_OUT: supabase-js tự nối lại. CLOSED thì không, phải mở kênh mới.
        if (status === 'CLOSED') this.reopenChannel()
      }))
  }

  private reopenChannel() {
    clearTimeout(this.reopenTimer)
    this.reopenTimer = setTimeout(() => {
      this.channelNo++
      void (this.closeChannel?.() ?? Promise.resolve()).catch(() => {}).then(() => { if (!this.stopped) this.openChannel() })
    }, REOPEN_CHANNEL_MS)
  }

  private take(change: Change | null) {
    if (!change || this.seen.has(change.i)) return
    this.seen.add(change.i)
    if (this.seen.size > MAX_SEEN) this.seen.delete(this.seen.values().next().value!)
    this.members.forEach((m) => m.loader.take(change))
  }

  private tellConnected() {
    if (this.subscribed === null) return
    const connected = this.subscribed && this.pollFailures < 2
    if (connected === this.told) return
    this.told = connected
    this.members.forEach((m) => m.onConnected?.(connected))
  }

  private schedulePoll() {
    if (this.stopped || this.polling) return
    clearTimeout(this.pollTimer)
    const delay = this.noRpc ? POLL_NO_RPC_MS
      : this.pollFailures ? backoff(this.pollFailures)
        : this.subscribed ? POLL_CONNECTED_MS : POLL_DISCONNECTED_MS
    this.pollTimer = setTimeout(() => void this.poll(), delay)
  }

  private async poll() {
    if (this.stopped || this.polling) return
    this.polling = true
    clearTimeout(this.pollTimer)
    const first = !this.started
    let reply: ChangesReply | null = null
    let noRpc = false
    try {
      const result = await withTimeout(
        this.client.rpc('pos_changes_since', { p_store_id: this.storeId, p_cursor: this.cursor as never }), POLL_TIMEOUT_MS)
      if (result !== TIMED_OUT) {
        noRpc = result.error?.code === 'PGRST202'
        const data = result.data as unknown as ChangesReply | null
        if (!result.error && data?.cursor) reply = data
      }
    } catch {
      // mất mạng: tính là một lượt hỏng như mọi lỗi khác
    }
    this.polling = false
    if (this.stopped) return

    this.started = true
    this.noRpc = noRpc
    this.pollFailures = reply || noRpc ? 0 : this.pollFailures + 1
    if (reply) {
      this.cursor = reply.cursor
      if (reply.reload) this.members.forEach((m) => { if (!first || m.loadOnStart) m.loader.loadAll() })
      else reply.changes?.forEach((c) => this.take(parseChange(c)))
    } else if (noRpc || first) {
      // Lượt đầu hỏng vẫn tải: màn cần có dữ liệu, hoặc ít nhất tự báo lỗi của mình.
      this.members.forEach((m) => { if (!first || m.loadOnStart) m.loader.loadAll() })
    }
    this.tellConnected()
    this.schedulePoll()
  }
}

const hubs = new WeakMap<BrowserClient, Map<string, Hub>>()
const closing = new WeakMap<BrowserClient, Map<string, Promise<unknown>>>()

function mapOf<V>(store: WeakMap<BrowserClient, Map<string, V>>, client: BrowserClient) {
  const found = store.get(client)
  if (found) return found
  const created = new Map<string, V>()
  store.set(client, created)
  return created
}

function hubOf(client: BrowserClient, storeId: string) {
  const open = mapOf(hubs, client)
  const existing = open.get(storeId)
  if (existing) return existing
  const closed = mapOf(closing, client)
  const hub = new Hub(client, storeId, closed.get(storeId) ?? Promise.resolve(), (done) => {
    open.delete(storeId)
    closed.set(storeId, done)
  })
  open.set(storeId, hub)
  return hub
}

/**
 * Nghe thay đổi của một quán rồi tải lại đúng phần vừa đổi.
 *
 * - `load(null)` = tải đầy đủ; `load({ phien: [...] })` = chỉ những khoá này (chủ đề nằm trong `keyed`).
 *   Trả `false` hoặc ném = hỏng: phần đó được giữ và đọc lại sau. `stale()` = true thì KHÔNG được áp kết quả.
 * - Mỗi màn chỉ có một lượt đọc chạy tại một thời điểm, nên trả lời cũ không ghi đè trả lời mới.
 * - `refresh()` tải đầy đủ ngay, xong khi có lượt đọc bắt đầu SAU lúc gọi (dùng sau khi ghi).
 */
export function watchStoreChanges({
  client, storeId, topics, keyed = [], load, onConnected, everyMs = FULL_RELOAD_MS, loadOnStart = true, eventTarget,
}: {
  client: BrowserClient
  storeId: string
  topics: readonly ChangeTopic[]
  keyed?: readonly ChangeTopic[]
  load: (keys: ChangedKeys | null, stale: () => boolean) => Promise<boolean | void>
  onConnected?: (connected: boolean) => void
  /** Tải đầy đủ theo nhịp: lưới an toàn 5 phút; 60 giây cho dữ liệu đổi theo GIỜ (khách sắp tới, máy in mất). null = không. */
  everyMs?: number | null
  loadOnStart?: boolean
  eventTarget?: WatchEventTarget
}) {
  const hub = hubOf(client, storeId)
  const loader = new Loader({ topics, keyed, load })
  const member: Member = { loader, loadOnStart, onConnected }
  hub.join(member)

  const every = everyMs === null ? undefined : setInterval(() => loader.loadAll(), everyMs)
  const wake = () => hub.wake()
  const onVisibility = () => { if (!document.hidden) hub.wake() }
  const target = eventTarget ?? (typeof window === 'undefined' ? null : window)
  target?.addEventListener('focus', wake)
  target?.addEventListener('online', wake)
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)

  return {
    refresh: () => loader.refresh(),
    dispose() {
      clearInterval(every)
      target?.removeEventListener('focus', wake)
      target?.removeEventListener('online', wake)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
      hub.leave(member)
    },
  }
}
