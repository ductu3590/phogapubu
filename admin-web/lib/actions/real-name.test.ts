import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  operator: { userId: 'u1', role: 'store_staff', storeId: 's1' } as { userId: string; role: string; storeId: string | null },
  update: vi.fn(), filters: [] as [string, unknown][], result: { data: [{ user_id: 'u1' }] as unknown[], error: null as unknown },
  updateUser: vi.fn(),
}))
vi.mock('@/lib/auth/operator', () => ({ requireOperator: async () => m.operator, signedInEmail: async () => 'yg-nv1@mevo.vn' }))
vi.mock('@/lib/supabase/server', () => {
  const query = { eq: (k: string, v: unknown) => { m.filters.push([k, v]); return query }, select: async () => m.result }
  return {
    createAdminClient: () => ({ from: () => ({ update: (row: unknown) => { m.update(row); return query } }) }),
    createClient: async () => ({ auth: { updateUser: m.updateUser } }),
  }
})
const { saveMyRealName } = await import('./real-name')

beforeEach(() => {
  vi.clearAllMocks()
  m.filters.length = 0
  m.operator = { userId: 'u1', role: 'store_staff', storeId: 's1' }
  m.result = { data: [{ user_id: 'u1' }], error: null }
  m.updateUser.mockResolvedValue({ error: null })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('saveMyRealName', () => {
  it('chỉ sửa tên trên dòng của chính người đang đăng nhập', async () => {
    await expect(saveMyRealName('  Trần Thị  Lan ')).resolves.toEqual({ ok: true })
    expect(m.update).toHaveBeenCalledWith({ display_name: 'Trần Thị Lan' })
    expect(m.filters).toEqual([['user_id', 'u1'], ['store_id', 's1']])
    expect(m.updateUser).toHaveBeenCalledWith({ data: { full_name: 'Trần Thị Lan' } })
  })
  it.each(['', 'Nhân viên 1', 'yg-nv1'])('không nhận %j', async (name) => {
    expect((await saveMyRealName(name)).ok).toBe(false)
    expect(m.update).not.toHaveBeenCalled()
  })
  it('superadmin và lỗi lưu đều trả lỗi, không ném', async () => {
    m.result = { data: [], error: null }
    expect((await saveMyRealName('Trần Thị Lan')).ok).toBe(false)
    m.operator = { userId: 'u1', role: 'mevo_superadmin', storeId: null }
    expect((await saveMyRealName('Trần Thị Lan')).ok).toBe(false)
    expect(m.updateUser).not.toHaveBeenCalled()
  })
})
