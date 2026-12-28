import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FLOOR_SAVE_UNSURE } from '@/lib/floor-canvas'

const mocks = vi.hoisted(() => ({ owner: vi.fn(), rpc: vi.fn() }))

vi.mock('@/lib/auth/operator', () => ({ requireStoreOwnerStoreId: mocks.owner, requirePosOperatorStoreId: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => ({ rpc: mocks.rpc })) }))

const { saveFloorCanvas } = await import('./floor-layout')

const line = { dir: 'v' as const, at: 3, from: 0, to: 5 }
const draft = {
  version: 7,
  areas: [{ id: 'a', name: 'Sân', color: 'pink' }],
  lines: [line],
  tables: [{ id: 't1', table_number: 'S11', area_id: 'a', pos_x: 3, pos_y: 0 }],
}

describe('saveFloorCanvas', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.owner.mockResolvedValue('store-1')
  })

  it('gửi đúng giao kèo pos_save_floor_canvas và trả sơ đồ mới', async () => {
    mocks.rpc.mockResolvedValue({ data: { version: 8, mode: 'canvas', lines: [line], areas: draft.areas, tables: draft.tables }, error: null })
    await expect(saveFloorCanvas(draft)).resolves.toEqual({
      ok: true, snapshot: { version: 8, mode: 'canvas', lines: [line], areas: draft.areas, tables: draft.tables },
    })
    expect(mocks.rpc).toHaveBeenCalledWith('pos_save_floor_canvas', {
      p_version: 7, p_areas: draft.areas, p_tables: [{ id: 't1', area_id: 'a', pos_x: 3, pos_y: 0 }], p_lines: [line],
    })
  })
  it('lỗi của máy chủ trả nguyên văn', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'Có hai bàn chồng nhau trên sơ đồ', code: 'P0001' } })
    await expect(saveFloorCanvas(draft)).resolves.toEqual({ ok: false, error: 'Có hai bàn chồng nhau trên sơ đồ' })
  })
  it('rớt mạng tới cơ sở dữ liệu (supabase-js trả lỗi mã rỗng): chưa xác nhận, không lộ câu tiếng Anh', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'TypeError: fetch failed', code: '' } })
    await expect(saveFloorCanvas(draft)).resolves.toEqual({ ok: false, error: FLOOR_SAVE_UNSURE })
  })
  it('máy chủ chưa có hàm mới: báo tiếng Việt, không lộ câu của PostgREST', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'Could not find the function public.pos_save_floor_canvas', code: 'PGRST202' } })
    await expect(saveFloorCanvas(draft)).resolves.toEqual({ ok: false, error: 'Máy chủ chưa được cập nhật để lưu sơ đồ này. Báo MEVO rồi thử lại sau.' })
  })
  it('không phải chủ quán: không gọi máy chủ, trả lỗi chứ không ném', async () => {
    mocks.owner.mockRejectedValue(new Error('no'))
    expect((await saveFloorCanvas(draft)).ok).toBe(false)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})
