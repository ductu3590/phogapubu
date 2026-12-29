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
