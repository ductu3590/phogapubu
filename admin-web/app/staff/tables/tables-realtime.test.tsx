import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeChangesClient } from '@/lib/testing/fake-changes-client'

// Không có DOM nên effect không tự chạy: giữ lại các effect của màn rồi chạy tay với cơ sở dữ liệu giả.
const mocks = vi.hoisted(() => ({
  effects: [] as (() => void | (() => void))[],
  client: null as unknown,
}))
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useEffect: (effect: () => void | (() => void)) => { mocks.effects.push(effect) },
}))
vi.mock('@/lib/actions/table-session', () => ({}))
vi.mock('@/lib/actions/service-requests', () => ({}))
vi.mock('@/lib/actions/void-requests', () => ({}))
vi.mock('@/lib/supabase/client', () => ({ createClient: () => mocks.client }))

import type { OpenTableSession } from '@/lib/actions/table-session'

const { default: TablesClient } = await import('./tables-client')

async function mount() {
  const fake = fakeChangesClient({
    list_open_table_sessions: () => ({ data: [], error: null }),
    read_open_sessions: () => ({ data: [], error: null }),
    get_public_store_workflow: () => ({ data: null, error: null }),
  })
  mocks.client = fake.client
  mocks.effects.length = 0
  renderToStaticMarkup(
    <TablesClient storeId="s1" canReset={false} paymentTiming="postpay" allTables={[]} initialSessions={[]} initialError={null} areas={[]} />,
  )
  const cleanups = mocks.effects.map((effect) => effect())
  await vi.advanceTimersByTimeAsync(0)
  return { ...fake, unmount: () => cleanups.forEach((cleanup) => cleanup?.()) }
}

describe('màn Bàn nghe thay đổi', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(async () => { await vi.advanceTimersByTimeAsync(5_000); vi.useRealTimers() })

  it('một bill đổi thì chỉ đọc lại bill đó, không qua server action', async () => {
    const s = await mount()
    s.change('phien', 'bill-1')
    s.change('phien', 'bill-1')
    await vi.advanceTimersByTimeAsync(100)
    expect(s.calls('read_open_sessions')).toEqual([{ p_store_id: 's1', p_session_ids: ['bill-1'] }])
    expect(s.calls('list_open_table_sessions')).toHaveLength(1)
    s.unmount()
  })

  it('rời màn trong lúc chờ: không tải nữa', async () => {
    const s = await mount()
    s.change('phien', 'bill-1')
    s.unmount()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(s.calls('read_open_sessions')).toHaveLength(0)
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
