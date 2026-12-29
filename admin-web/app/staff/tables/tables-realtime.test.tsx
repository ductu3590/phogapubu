import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Không có DOM nên effect không tự chạy: giữ lại các effect của màn rồi chạy tay với kênh Realtime giả.
const mocks = vi.hoisted(() => ({
  effects: [] as (() => void | (() => void))[],
  list: vi.fn(),
  events: new Map<string, () => void>(),
  status: { emit: (() => {}) as (status: string) => void },
}))
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useEffect: (effect: () => void | (() => void)) => { mocks.effects.push(effect) },
}))
vi.mock('@/lib/actions/table-session', () => ({ listOpenTableSessions: mocks.list }))
vi.mock('@/lib/actions/service-requests', () => ({}))
vi.mock('@/lib/actions/void-requests', () => ({}))
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => {
    const channel = {
      on: (_type: string, filter: { table: string }, fn: () => void) => { mocks.events.set(filter.table, fn); return channel },
      subscribe: (fn: (status: string) => void) => { mocks.status.emit = fn; return channel },
    }
    return { realtime: { setAuth: async () => {} }, channel: () => channel, removeChannel: vi.fn() }
  },
}))

import type { OpenTableSession } from '@/lib/actions/table-session'

const { default: TablesClient } = await import('./tables-client')

async function mount(): Promise<() => void> {
  mocks.effects.length = 0
  renderToStaticMarkup(
    <TablesClient storeId="s1" canReset={false} paymentTiming="postpay" allTables={[]} initialSessions={[]} initialError={null} areas={[]} />,
  )
  const cleanups = mocks.effects.map((effect) => effect())
  // Kênh chỉ mở sau khi gắn xong phiên đăng nhập (lib/realtime-auth.ts).
  await vi.advanceTimersByTimeAsync(0)
  return () => cleanups.forEach((cleanup) => cleanup?.())
}

describe('màn Bàn nghe Realtime', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mocks.list.mockReset().mockResolvedValue({ ok: true, sessions: [] })
  })
  afterEach(() => { vi.useRealTimers() })

  it('một lần duyệt bắn hai sự kiện (đơn, phiên): chỉ tải lại một lần', async () => {
    const unmount = await mount()
    mocks.events.get('orders')!()
    await vi.advanceTimersByTimeAsync(100)
    mocks.events.get('table_sessions')!()
    expect(mocks.list).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(300)
    expect(mocks.list).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(mocks.list).toHaveBeenCalledTimes(1)
    unmount()
  })

  it('kênh nối xong thì tải ngay, không chờ', async () => {
    const unmount = await mount()
    mocks.status.emit('SUBSCRIBED')
    expect(mocks.list).toHaveBeenCalledTimes(1)
    unmount()
  })

  it('rời màn trong lúc chờ: không tải nữa', async () => {
    const unmount = await mount()
    mocks.events.get('session_tables')!()
    unmount()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(mocks.list).not.toHaveBeenCalled()
  })
})

// Máy chủ chạy giờ UTC vẽ trang này trước: giờ phải theo Việt Nam, không thì React báo lỗi #418 khi tải trang.
describe('giờ trên màn Bàn', () => {
  const cu = process.env.TZ
  afterEach(() => { if (cu === undefined) delete process.env.TZ; else process.env.TZ = cu })

  it('giờ mở bàn theo giờ Việt Nam dù tiến trình chạy múi giờ khác', () => {
    process.env.TZ = 'UTC'
    const session = {
      session_id: 's1', table_number: 'Bàn 1', tables: [], orders: [], order_count: 0, total: 0, unpaid_total: 0,
      opened_at: '2026-12-20T18:30:00.000Z', opened_by: 'staff', is_open_ordering: false, has_host: true,
      needs_review: false, idle_timeout_minutes: 90,
    } as unknown as OpenTableSession
    expect(new Date(session.opened_at).getHours()).toBe(18)
    const html = renderToStaticMarkup(
      <TablesClient storeId="s1" canReset={false} paymentTiming="postpay" allTables={[]} initialSessions={[session]} initialError={null} areas={[]} />,
    )
    expect(html).toContain('mở lúc 01:30')
  })
})
