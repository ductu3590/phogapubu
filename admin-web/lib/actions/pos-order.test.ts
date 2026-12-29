import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireOwner: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
  getSession: vi.fn(),
}))

vi.mock('@/lib/auth/operator', () => ({
  requirePosOperatorStoreId: mocks.requireOwner,
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({ rpc: mocks.rpc, from: mocks.from, auth: { getSession: mocks.getSession } })),
}))

const { addManualItems, rejectOrder, setOrderItemQuantity, voidOrderItem, walkInOrder } = await import('./pos-order')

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

describe('setOrderItemQuantity: tìm lần sửa vừa lưu để in phiếu huỷ', () => {
  const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const token = `${b64url({ alg: 'HS256' })}.${b64url({ sub: 'u1' })}.chu-ky`
  const query = { select: vi.fn(), eq: vi.fn(), order: vi.fn(), limit: vi.fn(), maybeSingle: vi.fn() }
  const saved = { ok: true, orderId: 'o1', totalAmount: 45_000, alreadyApplied: false }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireOwner.mockResolvedValue('store-1')
    mocks.rpc.mockResolvedValue({ data: { order_id: 'o1', total_amount: 45_000 }, error: null })
    mocks.getSession.mockResolvedValue({ data: { session: { access_token: token } } })
    for (const step of [query.select, query.eq, query.order, query.limit]) step.mockReturnValue(query)
    query.maybeSingle.mockResolvedValue({ data: { id: 'c9' }, error: null })
    mocks.from.mockReturnValue(query)
  })

  it('trả id dòng mới nhất của món, do chính người này sửa, đúng số mới', async () => {
    await expect(setOrderItemQuantity('i1', 3, 'Khách gọi nhầm')).resolves.toEqual({ ...saved, changeId: 'c9' })
    expect(mocks.from).toHaveBeenCalledWith('order_item_quantity_changes')
    expect(query.eq.mock.calls).toEqual([['order_item_id', 'i1'], ['changed_by', 'u1'], ['new_quantity', 3]])
    expect(query.order).toHaveBeenCalledWith('changed_at', { ascending: false })
    expect(query.limit).toHaveBeenCalledWith(1)
  })

  it.each([
    ['không thấy dòng nào', () => query.maybeSingle.mockResolvedValue({ data: null, error: null })],
    ['DB báo lỗi', () => query.maybeSingle.mockResolvedValue({ data: null, error: { message: 'timeout' } })],
    ['đọc ném lỗi', () => query.maybeSingle.mockRejectedValue(new Error('fetch failed'))],
    ['không biết ai đang đăng nhập', () => mocks.getSession.mockResolvedValue({ data: { session: null } })],
  ])('%s: số lượng vẫn là đã lưu, changeId null', async (_name, arrange) => {
    arrange()
    await expect(setOrderItemQuantity('i1', 3, 'Khách gọi nhầm')).resolves.toEqual({ ...saved, changeId: null })
  })

  it('RPC từ chối: trả lỗi, không đọc lịch sử', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'Bill này không còn được điều chỉnh' } })
    await expect(setOrderItemQuantity('i1', 3, 'x')).resolves.toEqual({ ok: false, error: 'Bill này không còn được điều chỉnh' })
    expect(mocks.from).not.toHaveBeenCalled()
  })
})

describe.each([
  ['addManualItems', () => addManualItems('s1', [{ menu_item_id: 'm1', quantity: 1 }], 'req-1')],
  ['walkInOrder', () => walkInOrder('t1', [{ menu_item_id: 'm1', quantity: 1 }], 'req-1')],
])('%s: phân biệt chắc chắn chưa lưu với chưa rõ', (_name, call) => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireOwner.mockResolvedValue('store-1')
  })

  it('RPC từ chối (có mã): câu của server, không phải chưa rõ', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'Phiên bàn không còn mở', code: 'P0001' } })
    await expect(call()).resolves.toEqual({ ok: false, error: 'Phiên bàn không còn mở' })
  })

  it('không tới được DB (mã rỗng): chưa rõ', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'TypeError: fetch failed', code: '' } })
    await expect(call()).resolves.toMatchObject({ ok: false, uncertain: true })
  })

  it('RPC không báo lỗi nhưng dữ liệu lạ: chưa rõ', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null })
    await expect(call()).resolves.toMatchObject({ ok: false, uncertain: true })
  })

  it('bị chặn trước RPC: chỉ nói về lần gửi này', async () => {
    mocks.requireOwner.mockRejectedValue(new Error('Không có quyền'))
    await expect(call()).resolves.toEqual({ ok: false, error: 'Không có quyền', thisTryOnly: true })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})

describe('walkInOrder: "vừa có khách" có thể là chính lần gửi trước', () => {
  const taken = { data: null, error: { message: 'Bàn 5 vừa có khách. Chọn bàn khác hoặc thêm món vào bill bàn đó', code: 'P0001' } }
  const call = () => walkInOrder('t1', [{ menu_item_id: 'm1', quantity: 1 }], 'req-1')
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.rpc.mockReset()
    mocks.requireOwner.mockResolvedValue('store-1')
  })

  it('hỏi lại cùng mã: lần trước đã lưu thì coi là thành công', async () => {
    mocks.rpc.mockResolvedValueOnce(taken)
      .mockResolvedValueOnce({ data: { order_id: 'o1', session_id: 's1', total_amount: 15_000, already_created: true }, error: null })
    await expect(call()).resolves.toEqual({ ok: true, orderId: 'o1', sessionId: 's1', totalAmount: 15_000 })
    expect(mocks.rpc.mock.calls[1]).toEqual(mocks.rpc.mock.calls[0])
  })

  it('bàn có khách khác thật: vẫn từ chối, chỉ hỏi lại một lần', async () => {
    mocks.rpc.mockResolvedValue(taken)
    await expect(call()).resolves.toEqual({ ok: false, error: taken.error.message })
    expect(mocks.rpc).toHaveBeenCalledTimes(2)
  })
})
