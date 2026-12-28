import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ requireOperator: vi.fn(), rpc: vi.fn() }))

vi.mock('@/lib/auth/operator', () => ({ requireOperator: mocks.requireOperator }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => ({ rpc: mocks.rpc })) }))

const { setSessionInfo } = await import('./table-session')

describe('setSessionInfo', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireOperator.mockResolvedValue({ userId: 'u1', role: 'store_cashier', storeId: 'store-1' })
    mocks.rpc.mockResolvedValue({ data: null, error: null })
  })
  afterEach(() => vi.restoreAllMocks())

  it('ô không sửa gửi null', async () => {
    await expect(setSessionInfo('s1', { note: 'gần cửa' })).resolves.toEqual({ ok: true })
    expect(mocks.rpc).toHaveBeenCalledWith('set_session_info', { p_session_id: 's1', p_customer_name: null, p_note: 'gần cửa' })
  })

  it('chuỗi rỗng gửi nguyên để xoá', async () => {
    await setSessionInfo('s1', { customerName: '' })
    expect(mocks.rpc).toHaveBeenCalledWith('set_session_info', { p_session_id: 's1', p_customer_name: '', p_note: null })
  })

  it.each(['store_owner', 'store_manager', 'store_cashier', 'store_staff'])('%s sửa được', async (role) => {
    mocks.requireOperator.mockResolvedValue({ userId: 'u1', role, storeId: 'store-1' })
    await expect(setSessionInfo('s1', { customerName: 'Anh Long' })).resolves.toEqual({ ok: true })
  })

  it('vai ngoài quán bị chặn trước RPC', async () => {
    mocks.requireOperator.mockResolvedValue({ userId: 'u1', role: 'mevo_superadmin', storeId: null })
    await expect(setSessionInfo('s1', { note: 'x' })).resolves.toEqual({ ok: false, error: 'Không có quyền' })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('lỗi của RPC trả nguyên văn', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'Bàn đã đóng, không sửa được nữa', code: 'P0001' } })
    await expect(setSessionInfo('s1', { note: 'x' })).resolves.toEqual({ ok: false, error: 'Bàn đã đóng, không sửa được nữa' })
  })

  it('không tới được DB (lỗi không mã) thì báo mạng, không lộ chữ tiếng Anh', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'TypeError: fetch failed', code: '' } })
    await expect(setSessionInfo('s1', { note: 'x' })).resolves.toEqual({ ok: false, error: 'Chưa lưu được, kiểm tra lại mạng!' })
  })

  it('lỗi máy chủ khác (DB chưa có hàm) không lộ tiếng Anh, ghi console.warn', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const rpcError = { message: 'Could not find the function public.set_session_info in the schema cache', code: 'PGRST202' }
    mocks.rpc.mockResolvedValue({ data: null, error: rpcError })
    await expect(setSessionInfo('s1', { note: 'x' })).resolves.toEqual({ ok: false, error: 'Chưa lưu được, tải lại trang rồi thử lại.' })
    expect(warn).toHaveBeenCalledWith(rpcError)
  })

  it('mất mạng làm RPC ném thì action vẫn trả lỗi, không ném', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    mocks.rpc.mockRejectedValue(new TypeError('fetch failed'))
    await expect(setSessionInfo('s1', { note: 'x' })).resolves.toEqual({ ok: false, error: 'Chưa lưu được, kiểm tra lại mạng!' })
  })
})
