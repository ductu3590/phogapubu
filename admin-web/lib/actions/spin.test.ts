import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RewardInput } from './spin'

// Giả lập Supabase admin client đủ cho saveRewards: select (kiểm sở hữu),
// delete, upsert. rows() lọc theo .eq / .in giống thật, nên select
// .eq('store_id','store-1').in('id',[...]) chỉ trả ô của store-1 → đúng cơ chế
// chốt store_id đang test. writes ghi lại mọi thao tác GHI (khác select).
const mocks = vi.hoisted(() => {
  const state = {
    rewards: [] as Array<{ id: string; store_id: string; label: string }>,
    writes: [] as Array<{ table: string; op: string; payload?: unknown; eq: Array<[string, unknown]> }>,
  }
  const from = vi.fn((table: string) => {
    const eq: Array<[string, unknown]> = []
    const inF: Array<[string, unknown[]]> = []
    let op = 'select'
    let payload: unknown
    const rows = () =>
      (state.rewards as Array<Record<string, unknown>>).filter(
        (r) => eq.every(([c, v]) => r[c] === v) && inF.every(([c, v]) => v.includes(r[c])),
      )
    const b: Record<string, unknown> = {}
    b.select = vi.fn(() => b)
    b.eq = vi.fn((c: string, v: unknown) => { eq.push([c, v]); return b })
    b.in = vi.fn((c: string, v: unknown[]) => { inF.push([c, v]); return b })
    b.not = vi.fn(() => b)
    b.update = vi.fn((p: unknown) => { op = 'update'; payload = p; return b })
    b.delete = vi.fn(() => { op = 'delete'; return b })
    b.upsert = vi.fn((p: unknown) => { op = 'upsert'; payload = p; return b })
    b.then = (resolve: (v: unknown) => void) => {
      if (op !== 'select') state.writes.push({ table, op, payload, eq: [...eq] })
      resolve({ data: op === 'select' ? rows() : null, error: null, count: rows().length })
    }
    return b
  })
  return { state, from, requireStoreOwnerStoreId: vi.fn(async () => 'store-1'), revalidatePath: vi.fn() }
})

vi.mock('@/lib/auth/operator', () => ({ requireStoreOwnerStoreId: mocks.requireStoreOwnerStoreId }))
vi.mock('@/lib/supabase/server', () => ({ createAdminClient: vi.fn(() => ({ from: mocks.from })) }))
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }))

const { saveRewards } = await import('./spin')

beforeEach(() => {
  vi.clearAllMocks()
  mocks.state.writes = []
  mocks.state.rewards = [
    { id: 'r1', store_id: 'store-1', label: 'Ô quán mình' },
    { id: 'rx', store_id: 'store-2', label: 'Ô quán khác' },
  ]
})

const gift = (over: Partial<RewardInput>): RewardInput => ({
  label: 'Quà', type: 'gift', weight: 1, is_active: true, ...over,
})

describe('saveRewards — chốt store_id (hunt-idor)', () => {
  it('gửi id của quán khác → từ chối, KHÔNG ghi gì (không delete, không upsert)', async () => {
    const res = await saveRewards([gift({ id: 'rx', label: 'Cướp ô' })])
    expect(res).toEqual({ error: 'Dữ liệu ô quay không hợp lệ.' })
    expect(mocks.state.writes).toEqual([])
  })

  it('trộn id của quán mình + id lạ → vẫn từ chối cả lệnh', async () => {
    const res = await saveRewards([gift({ id: 'r1' }), gift({ id: 'rx' })])
    expect(res).toEqual({ error: 'Dữ liệu ô quay không hợp lệ.' })
    expect(mocks.state.writes).toEqual([])
  })

  it('chỉ id của chính quán → chạy tiếp (delete + upsert)', async () => {
    const res = await saveRewards([gift({ id: 'r1', label: 'Sửa ô mình', weight: 2 })])
    expect(res).toEqual({})
    const ops = mocks.state.writes.map((w) => w.op)
    expect(ops).toContain('delete')
    expect(ops).toContain('upsert')
  })

  it('ô mới hoàn toàn (không id) → bỏ qua kiểm, vẫn upsert', async () => {
    const res = await saveRewards([gift({ label: 'Ô mới' })])
    expect(res).toEqual({})
    expect(mocks.state.writes.map((w) => w.op)).toContain('upsert')
  })
})
