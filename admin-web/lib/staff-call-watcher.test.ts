import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watchStaffCalls } from './staff-call-watcher'
import { fakeChangesClient } from './testing/fake-changes-client'
import type { ServiceRequestRow } from './actions/service-requests'

const row = (id = 'r1', patch: Partial<ServiceRequestRow> = {}): ServiceRequestRow => ({
  id, store_id: 's1', table_id: 't1', table_number: 'Bàn 1', type: 'call_staff', session_id: 'session1',
  created_at: '2026-12-28T01:00:00Z', last_ping_at: '2026-12-28T01:00:00Z', ping_count: 1,
  resolved_at: null, resolved_by: null, ...patch,
})

type Answer = { data: ServiceRequestRow[] | null; error: { message: string } | null }
async function setup() {
  const answer = { now: { data: [], error: null } as Answer }
  const fake = fakeChangesClient({ list_open_service_requests: () => answer.now })
  const onRows = vi.fn(), onError = vi.fn(), onNew = vi.fn()
  const watcher = watchStaffCalls({ client: fake.client, storeId: 's1', initial: [], onRows, onError, onNew })
  await vi.advanceTimersByTimeAsync(0)
  return { ...fake, watcher, answer, onRows, onError, onNew }
}

describe('chuông Gọi nhân viên ở POS và /staff', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(async () => { await vi.advanceTimersByTimeAsync(5_000); vi.useRealTimers() })

  it('đọc thẳng vào cơ sở dữ liệu, đúng quán; không có gì xảy ra thì 4 phút không đọc lại', async () => {
    const s = await setup()
    await vi.advanceTimersByTimeAsync(240_000)
    expect(s.calls('list_open_service_requests')).toEqual([{ p_store_id: 's1' }])
    s.watcher.dispose()
  })

  it('khách bấm gọi thì hiện và kêu ngay; bấm lại lần nữa thì kêu lần nữa', async () => {
    const s = await setup()
    s.answer.now = { data: [row()], error: null }
    s.change('goi')
    await vi.advanceTimersByTimeAsync(100)
    expect(s.onRows).toHaveBeenLastCalledWith([row()])
    expect(s.onNew).toHaveBeenCalledTimes(1)
    s.change('goi') // tin trùng, không ai gọi thêm: không kêu
    await vi.advanceTimersByTimeAsync(100)
    expect(s.onNew).toHaveBeenCalledTimes(1)
    s.answer.now = { data: [row('r1', { last_ping_at: '2026-12-28T01:05:00Z', ping_count: 2 })], error: null }
    s.change('goi')
    await vi.advanceTimersByTimeAsync(100)
    expect(s.onNew).toHaveBeenCalledTimes(2)
    s.watcher.dispose()
  })

  it('cơ sở dữ liệu trả lỗi thì báo lỗi, không xoá thẻ đang hiện, rồi tự đọc lại', async () => {
    const s = await setup()
    s.onRows.mockClear()
    s.answer.now = { data: null, error: { message: 'Không có quyền' } }
    s.change('goi')
    await vi.advanceTimersByTimeAsync(100)
    expect(s.onError).toHaveBeenLastCalledWith('Không có quyền')
    expect(s.onRows).not.toHaveBeenCalled()
    s.answer.now = { data: [row()], error: null }
    await vi.advanceTimersByTimeAsync(3_000)
    expect(s.onNew).toHaveBeenCalledWith([row()])
    s.watcher.dispose()
  })

  // Luật "không poll bằng server action" (CLAUDE.md): đi vòng server action là 3 lượt vào DB cho mỗi lần hỏi.
  it('thanh gọi không còn hỏi qua server action', () => {
    const source = readFileSync(new URL('../app/staff/service-call-bar.tsx', import.meta.url), 'utf8')
    expect(source).not.toContain('listOpenServiceRequests')
    expect(source).toContain('watchStaffCalls(')
  })
})
