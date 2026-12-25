import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ requireOperator: vi.fn(), rpc: vi.fn() }))
vi.mock('@/lib/auth/operator', () => ({ requireOperator: mocks.requireOperator }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => ({ rpc: mocks.rpc })) }))

const { savePreorder, cancelPreorder } = await import('./reservation-preorders')

const items = [{ menu_item_id: 'm1', quantity: 2, variant_id: null, topping_ids: ['t1'], note: 'ít cay' }]

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireOperator.mockResolvedValue({ role: 'store_cashier', storeId: 'store-1' })
})

describe('savePreorder', () => {
  it('gửi đúng contract và trả tổng tiền của server', async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: true, already: false, order_id: 'o1', revision: 1, released_revision: 0, total_amount: 540000 }, error: null })
    await expect(savePreorder('r1', items, '  Bàn sinh nhật ', 0, 'req-1')).resolves.toEqual({
      ok: true, already: false, orderId: 'o1', revision: 1, releasedRevision: 0, totalAmount: 540000,
    })
    expect(mocks.rpc).toHaveBeenCalledWith('pos_save_reservation_preorder', {
      p_reservation_id: 'r1', p_items: items, p_note: 'Bàn sinh nhật', p_expected_revision: 0, p_client_request_id: 'req-1',
    })
  })

  it('lỗi RPC → trả câu của server, không ném', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'Món đặt trước vừa được thay đổi, vui lòng tải lại' } })
    await expect(savePreorder('r1', items, '', 2, 'req-2')).resolves.toEqual({ ok: false, error: 'Món đặt trước vừa được thay đổi, vui lòng tải lại' })
    expect(mocks.rpc.mock.calls[0][1].p_note).toBeNull()
  })

  it('nhân viên phục vụ bị chặn trước RPC', async () => {
    mocks.requireOperator.mockResolvedValue({ role: 'store_staff', storeId: 'store-1' })
    await expect(savePreorder('r1', items, '', 0, 'req-3')).resolves.toMatchObject({ ok: false })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})

describe('cancelPreorder', () => {
  it('gửi đúng contract', async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: true, already: false, waste_review_required: true }, error: null })
    await expect(cancelPreorder('o1', 2, 'req-4')).resolves.toEqual({ ok: true, already: false, wasteReviewRequired: true })
    expect(mocks.rpc).toHaveBeenCalledWith('pos_cancel_reservation_preorder', { p_order_id: 'o1', p_expected_revision: 2, p_client_request_id: 'req-4' })
  })

  it('lỗi và chưa đăng nhập → { ok: false }', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'Khách đã đến — thêm món trong bill của bàn' } })
    await expect(cancelPreorder('o1', 2, 'req-5')).resolves.toEqual({ ok: false, error: 'Khách đã đến — thêm món trong bill của bàn' })
    mocks.requireOperator.mockRejectedValue(new Error('Vui lòng đăng nhập'))
    await expect(cancelPreorder('o1', 2, 'req-6')).resolves.toEqual({ ok: false, error: 'Vui lòng đăng nhập' })
  })
})
