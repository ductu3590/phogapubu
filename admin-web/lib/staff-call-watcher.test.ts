import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STAFF_CALL_POLL_MS, watchStaffCalls } from './staff-call-watcher'
import type { ServiceRequestRow } from './actions/service-requests'

const row = (id = 'r1', patch: Partial<ServiceRequestRow> = {}): ServiceRequestRow => ({
  id, store_id: 's1', table_id: 't1', table_number: 'Bàn 1', type: 'call_staff', session_id: 'session1',
  created_at: '2026-12-28T01:00:00Z', last_ping_at: '2026-12-28T01:00:00Z', ping_count: 1,
  resolved_at: null, resolved_by: null, ...patch,
})

async function setup(rows: ServiceRequestRow[] = []) {
  let event!: () => void
  const channel = {
    on: vi.fn((_kind: string, _filter: unknown, callback: () => void) => { event = callback; return channel }),
    subscribe: vi.fn(() => channel),
  }
  const rpc = vi.fn(async (): Promise<{ data: ServiceRequestRow[] | null; error: { message: string } | null }> => ({ data: rows, error: null }))
  const client = { realtime: { setAuth: vi.fn(async () => {}) }, channel: vi.fn(() => channel), removeChannel: vi.fn(), rpc }
  const onRows = vi.fn(), onError = vi.fn(), onNew = vi.fn()
  const watcher = watchStaffCalls({ client: client as never, storeId: 's1', initial: [], onRows, onError, onNew })
  // Kênh chỉ mở sau khi gắn xong phiên đăng nhập (lib/realtime-auth.ts).
  await vi.advanceTimersByTimeAsync(0)
  return { watcher, rpc, onRows, onError, onNew, event: () => event() }
}

describe('thanh Gọi nhân viên ở /staff', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('mỗi lần hỏi chỉ một lượt gọi thẳng vào cơ sở dữ liệu, đúng quán', async () => {
    const s = await setup()
    await vi.advanceTimersByTimeAsync(150)
    expect(s.rpc.mock.calls).toEqual([['list_open_service_requests', { p_store_id: 's1' }]])
    s.watcher.dispose()
  })

  it('không có gì xảy ra thì 5 giây hỏi một lần: 1 phút không quá 13 lượt', async () => {
    const s = await setup()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(STAFF_CALL_POLL_MS).toBe(5_000)
    expect(s.rpc.mock.calls.length).toBeGreaterThanOrEqual(12)
    expect(s.rpc.mock.calls.length).toBeLessThanOrEqual(13)
    s.watcher.dispose()
  })

  it('khách bấm gọi thì tải ngay theo tín hiệu trực tiếp, không chờ nhịp 5 giây', async () => {
    const s = await setup()
    await vi.advanceTimersByTimeAsync(1_000)
    s.rpc.mockResolvedValue({ data: [row()], error: null })
    s.event()
    await vi.advanceTimersByTimeAsync(150)
    expect(s.onRows).toHaveBeenLastCalledWith([row()])
    expect(s.onNew).toHaveBeenCalledWith([row()])
    s.watcher.dispose()
  })

  it('mất tín hiệu trực tiếp thì nhịp dự phòng vẫn báo, chậm nhất hơn 5 giây', async () => {
    const s = await setup()
    await vi.advanceTimersByTimeAsync(1_000)
    s.rpc.mockResolvedValue({ data: [row()], error: null })
    await vi.advanceTimersByTimeAsync(STAFF_CALL_POLL_MS + 150)
    expect(s.onNew).toHaveBeenCalledWith([row()])
    s.watcher.dispose()
  })

  it('cơ sở dữ liệu trả lỗi thì báo lỗi, không xoá thẻ đang hiện', async () => {
    const s = await setup()
    s.rpc.mockResolvedValue({ data: null, error: { message: 'Không có quyền' } })
    await vi.advanceTimersByTimeAsync(150)
    expect(s.onError).toHaveBeenLastCalledWith('Không có quyền')
    expect(s.onRows).not.toHaveBeenCalled()
    s.watcher.dispose()
  })

  // Luật "không poll bằng server action" (CLAUDE.md): đi vòng server action là 3 lượt vào DB cho mỗi lần hỏi.
  it('thanh gọi không còn hỏi qua server action', () => {
    const source = readFileSync(new URL('../app/staff/service-call-bar.tsx', import.meta.url), 'utf8')
    expect(source).not.toContain('listOpenServiceRequests')
    expect(source).toContain('watchStaffCalls(')
  })
})
