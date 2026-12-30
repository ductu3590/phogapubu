import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OpenTableSession } from './actions/table-session'
import { mergeSessions, watchOpenSessions } from './open-sessions-watch'
import { fakeChangesClient } from './testing/fake-changes-client'

const bill = (id: string, opened_at: string, total = 0) => ({ session_id: id, opened_at, total, idle_timeout_minutes: 180 }) as unknown as OpenTableSession
const A = bill('A', '2026-12-29T10:00:00+00:00')
const B = bill('B', '2026-12-29T10:00:00.5+00:00')
const C = bill('C', '2026-12-29T11:00:00+00:00')

describe('mergeSessions', () => {
  it('thay đúng phiên được hỏi, giữ thứ tự mở bàn, không đụng phiên khác', () => {
    const next = mergeSessions([A, C], ['A', 'B'], [bill('B', B.opened_at), bill('A', A.opened_at, 9)])
    expect(next.map((s) => [s.session_id, s.total])).toEqual([['A', 9], ['B', 0], ['C', 0]])
    expect(next[2]).toBe(C)
  })
  it('hai bàn mở cùng lúc: bàn vừa đọc lại giữ nguyên chỗ', () => {
    const D = bill('D', A.opened_at)
    expect(mergeSessions([A, D], ['A'], [bill('A', A.opened_at, 9)]).map((s) => s.session_id)).toEqual(['A', 'D'])
  })
  it('phiên được hỏi mà không trả về là đã đóng: bỏ khỏi danh sách', () => {
    expect(mergeSessions([A, B, C], ['B'], []).map((s) => s.session_id)).toEqual(['A', 'C'])
  })
})

describe('watchOpenSessions', () => {
  let list: OpenTableSession[]
  let part: OpenTableSession[]
  let broken: boolean
  let missing: boolean
  const fail = { data: null, error: { message: 'kẹt' } }
  beforeEach(() => { vi.useFakeTimers(); list = [A, B]; part = []; broken = false; missing = false })
  afterEach(async () => { await vi.advanceTimersByTimeAsync(5_000); vi.useRealTimers() })

  async function setup() {
    const fake = fakeChangesClient({
      list_open_table_sessions: () => broken ? fail : { data: list, error: null },
      read_open_sessions: () => missing ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }
        : broken ? fail : { data: part, error: null },
      get_public_store_workflow: () => ({ data: { table_session_idle_timeout_minutes: 120 }, error: null }),
    })
    const shown: OpenTableSession[][] = []
    const errors: (string | null)[] = []
    const watcher = watchOpenSessions({ client: fake.client, storeId: 's1', initial: [], onSessions: (s) => shown.push(s), onError: (e) => errors.push(e) })
    await vi.advanceTimersByTimeAsync(0)
    return { ...fake, watcher, shown, errors, ids: () => shown.at(-1)!.map((s) => s.session_id) }
  }

  it('một bill đổi thì chỉ hỏi đúng bill đó, vẫn mang hạn chờ của quán', async () => {
    const s = await setup()
    expect(s.ids()).toEqual(['A', 'B'])
    part = [bill('B', B.opened_at, 50_000)]
    s.change('phien', 'B')
    await vi.advanceTimersByTimeAsync(100)
    expect(s.calls('read_open_sessions')).toEqual([{ p_store_id: 's1', p_session_ids: ['B'] }])
    expect(s.calls('list_open_table_sessions')).toHaveLength(1)
    expect(s.shown.at(-1)![1]).toMatchObject({ session_id: 'B', total: 50_000, idle_timeout_minutes: 120 })
    s.watcher.dispose()
  })

  it('đổi tên bàn, đổi cài đặt quán thì tải đầy đủ', async () => {
    const s = await setup()
    s.change('so_do')
    await vi.advanceTimersByTimeAsync(100)
    expect(s.calls('list_open_table_sessions')).toHaveLength(2)
    s.watcher.dispose()
  })

  it('đọc hỏng: giữ bill đang hiện, báo lỗi, rồi tự đọc lại đúng bill đó', async () => {
    const s = await setup()
    broken = true
    s.change('phien', 'A')
    await vi.advanceTimersByTimeAsync(100)
    expect(s.shown).toHaveLength(1)
    expect(s.errors.at(-1)).toBe('kẹt')
    broken = false
    await vi.advanceTimersByTimeAsync(3_000)
    expect(s.calls('read_open_sessions').at(-1)).toEqual({ p_store_id: 's1', p_session_ids: ['A'] })
    expect(s.ids()).toEqual(['B'])
    expect(s.errors.at(-1)).toBeNull()
    s.watcher.dispose()
  })

  it('máy chủ chưa có hàm đọc từng bill (mới áp mig 170, chưa có 171) thì tải đầy đủ ngay', async () => {
    const s = await setup()
    missing = true
    list = [A, bill('B', B.opened_at, 70_000)]
    s.change('phien', 'B')
    await vi.advanceTimersByTimeAsync(100)
    expect(s.ids()).toEqual(['A', 'B'])
    expect(s.shown.at(-1)![1].total).toBe(70_000)
    expect(s.errors.at(-1)).toBeNull()
    s.watcher.dispose()
  })

  it('rời màn giữa lúc đọc thì không áp kết quả', async () => {
    const s = await setup()
    const n = s.shown.length
    void s.watcher.refresh()
    s.watcher.dispose()
    await vi.advanceTimersByTimeAsync(100)
    expect(s.shown).toHaveLength(n)
  })
})
