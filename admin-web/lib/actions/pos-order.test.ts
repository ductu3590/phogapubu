import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireOwner: vi.fn(),
  rpc: vi.fn(),
}))

vi.mock('@/lib/auth/operator', () => ({
  requirePosOperatorStoreId: mocks.requireOwner,
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({ rpc: mocks.rpc })),
}))

const { rejectOrder, voidOrderItem } = await import('./pos-order')

describe('rejectOrder', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireOwner.mockResolvedValue('store-1')
    mocks.rpc.mockResolvedValue({
      data: { already: false, status: 'cancelled' },
      error: null,
    })
  })

  it('gửi đúng lý do chọn nhanh tới RPC từ chối đơn', async () => {
    await expect(rejectOrder('order-1', 'out_of_stock', null)).resolves.toEqual({
      ok: true,
      already: false,
      status: 'cancelled',
    })
    expect(mocks.rpc).toHaveBeenCalledWith('pos_reject_order', {
      p_order_id: 'order-1',
      p_reason_code: 'out_of_stock',
      p_reason_note: null,
    })
  })

  it('không gọi RPC khi lý do khác không có nội dung', async () => {
    await expect(rejectOrder('order-1', 'other', '   ')).resolves.toEqual({
      ok: false,
      error: 'Vui lòng nhập lý do khác',
    })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('chặn trước RPC nếu không phải chủ quán', async () => {
    mocks.requireOwner.mockRejectedValue(new Error('Chỉ chủ quán'))
    await expect(rejectOrder('order-1', 'duplicate', null)).resolves.toEqual({
      ok: false,
      error: 'Chỉ chủ quán',
    })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})

describe('voidOrderItem', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireOwner.mockResolvedValue('store-1')
    mocks.rpc.mockResolvedValue({ data: { order_id: 'o1', total_amount: 1000 }, error: null })
  })

  it('lý do trống thì trả lỗi, không gọi RPC', async () => {
    await expect(voidOrderItem('i1', 'cancelled', '   ')).resolves.toEqual({ ok: false, error: 'Cần chọn lý do' })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('cắt khoảng trắng và giới hạn 200 ký tự ở server', async () => {
    await voidOrderItem('i1', 'gift', `  ${'a'.repeat(300)}  `)
    expect(mocks.rpc).toHaveBeenCalledWith('pos_void_order_item', {
      p_order_item_id: 'i1',
      p_void_type: 'gift',
      p_reason: 'a'.repeat(200),
    })
  })
})
