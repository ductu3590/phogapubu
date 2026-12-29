import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BILL_EDIT_CONNECTION_ERROR } from '@/lib/pos-bill-history'

const mocks = vi.hoisted(() => ({
  requireOperator: vi.fn(),
  requirePos: vi.fn(),
  rpc: vi.fn(),
}))

vi.mock('@/lib/auth/operator', () => ({
  requireOperator: mocks.requireOperator,
  requirePosOperatorStoreId: mocks.requirePos,
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({ rpc: mocks.rpc })),
}))

const { decideItemVoid, requestItemVoid } = await import('./void-requests')

beforeEach(() => {
  vi.clearAllMocks()
  mocks.rpc.mockReset()
  mocks.requireOperator.mockResolvedValue({ role: 'store_staff', storeId: 's1' })
  mocks.requirePos.mockResolvedValue('s1')
})

describe('requestItemVoid', () => {
  beforeEach(() => mocks.rpc.mockResolvedValue({ data: { ok: true, request_id: 'r1', already: false }, error: null }))

  it('gửi món, số lượng, lý do đã cắt khoảng trắng và giới hạn 200 ký tự', async () => {
    await expect(requestItemVoid('i1', 2, `  ${'a'.repeat(300)}  `)).resolves.toEqual({ ok: true })
    expect(mocks.rpc).toHaveBeenCalledWith('request_item_void', {
      p_order_item_id: 'i1', p_quantity: 2, p_reason: 'a'.repeat(200),
    })
  })

  it('lý do trống: không gọi RPC', async () => {
    await expect(requestItemVoid('i1', 1, '   ')).resolves.toEqual({ ok: false, error: 'Cần chọn lý do' })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it.each([0, -1, 1.5, Number.NaN])('số lượng %s: không gọi RPC', async (quantity) => {
    await expect(requestItemVoid('i1', quantity, 'Hết đồ')).resolves.toEqual({ ok: false, error: 'Số lượng phải từ 1 trở lên' })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('không có quyền: không gọi RPC', async () => {
    mocks.requireOperator.mockRejectedValue(new Error('Tài khoản chưa được cấp quyền vận hành'))
    await expect(requestItemVoid('i1', 1, 'Hết đồ')).resolves.toEqual({ ok: false, error: 'Tài khoản chưa được cấp quyền vận hành' })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})

describe('decideItemVoid', () => {
  it('duyệt: trả món và mã lần đổi số lượng', async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: true, order_item_id: 'i1', change_id: 'c1' }, error: null })
    await expect(decideItemVoid('r1', true)).resolves.toEqual({ ok: true, orderItemId: 'i1', changeId: 'c1' })
    expect(mocks.rpc).toHaveBeenCalledWith('decide_item_void', { p_request_id: 'r1', p_approve: true })
  })

  it('không duyệt: changeId null', async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: true, order_item_id: 'i1', change_id: null }, error: null })
    await expect(decideItemVoid('r1', false)).resolves.toEqual({ ok: true, orderItemId: 'i1', changeId: null })
  })

  it('chỉ vai POS: không gọi RPC', async () => {
    mocks.requirePos.mockRejectedValue(new Error('Chỉ chủ quán hoặc thu ngân mới thao tác được ở đây'))
    await expect(decideItemVoid('r1', true)).resolves.toEqual({ ok: false, error: 'Chỉ chủ quán hoặc thu ngân mới thao tác được ở đây' })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})

describe.each([
  ['requestItemVoid', () => requestItemVoid('i1', 1, 'Hết đồ')],
  ['decideItemVoid', () => decideItemVoid('r1', true)],
])('%s: lỗi', (_name, call) => {
  it('RPC từ chối: trả nguyên câu', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'Bill này không còn được điều chỉnh', code: 'P0001' } })
    await expect(call()).resolves.toEqual({ ok: false, error: 'Bill này không còn được điều chỉnh' })
  })

  it('không tới được DB (mã rỗng): báo lỗi kết nối', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'TypeError: fetch failed', code: '' } })
    await expect(call()).resolves.toEqual({ ok: false, error: BILL_EDIT_CONNECTION_ERROR })
  })

  it.each([
    ['57014', 'canceling statement due to statement timeout'],
    ['40P01', 'deadlock detected'],
    ['PGRST202', 'Could not find the function in the schema cache'],
  ])('lỗi hạ tầng có mã %s: câu chung tiếng Việt', async (code, message) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    mocks.rpc.mockResolvedValue({ data: null, error: { message, code } })
    await expect(call()).resolves.toEqual({ ok: false, error: 'Máy chủ đang bận, thử lại sau ít giây.' })
    expect(warn).toHaveBeenCalled()
  })

  it.each([
    ['fetch failed', new TypeError('fetch failed')],
    ['ECONNRESET', new Error('read ECONNRESET')],
    ['không phải Error', 'boom'],
  ])('kiểm quyền gặp lỗi mạng (%s): không lộ tiếng Anh, không gọi RPC', async (_case, thrown) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    mocks.requireOperator.mockRejectedValue(thrown)
    mocks.requirePos.mockRejectedValue(thrown)
    await expect(call()).resolves.toEqual({ ok: false, error: BILL_EDIT_CONNECTION_ERROR })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('gọi mạng bị reject: không ném, báo lỗi kết nối', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    mocks.rpc.mockRejectedValue(new Error('fetch failed'))
    await expect(call()).resolves.toEqual({ ok: false, error: BILL_EDIT_CONNECTION_ERROR })
  })

  it('không lỗi mà dữ liệu lạ', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null })
    await expect(call()).resolves.toEqual({ ok: false, error: 'Dữ liệu phản hồi không hợp lệ' })
  })
})
