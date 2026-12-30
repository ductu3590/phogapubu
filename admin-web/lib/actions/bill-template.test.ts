import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_BILL_TEMPLATE, parseBillTemplate, type BillTemplate } from '@/lib/bill-template'

const mocks = vi.hoisted(() => ({ requireOperator: vi.fn(), rpc: vi.fn(), revalidatePath: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }))
vi.mock('@/lib/auth/operator', () => ({ requireOperator: mocks.requireOperator }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc: mocks.rpc }) }))

const { saveBillTemplate } = await import('./bill-template')

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.requireOperator.mockResolvedValue({ role: 'store_owner', storeId: 'store-1', userId: 'u1' })
  mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null })
})

describe('saveBillTemplate', () => {
  it('chủ quán: làm sạch rồi ghi vào quán của phiên đăng nhập', async () => {
    const ban = { storeId: 'store-khac', blocks: [{ id: 'logo' }, { id: 'footer', text: 'x'.repeat(500), show: false }] }
    expect(await saveBillTemplate(ban as unknown as BillTemplate)).toEqual({ ok: true })
    expect(mocks.rpc).toHaveBeenCalledWith('save_bill_template', { p_store_id: 'store-1', p_layout: parseBillTemplate(ban) })
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/admin/settings/bill-template')
  })

  it('null = về mẫu gốc', async () => {
    expect(await saveBillTemplate(null)).toEqual({ ok: true })
    expect(mocks.rpc).toHaveBeenCalledWith('save_bill_template', { p_store_id: 'store-1', p_layout: null })
  })

  it.each(['store_manager', 'store_cashier', 'store_staff', 'mevo_superadmin'])('%s: từ chối, không ghi', async (role) => {
    mocks.requireOperator.mockResolvedValue({ role, storeId: role === 'mevo_superadmin' ? null : 'store-1', userId: 'u' })
    expect(await saveBillTemplate(DEFAULT_BILL_TEMPLATE)).toEqual({ ok: false, error: 'Chỉ chủ quán mới sửa được mẫu hoá đơn' })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('không xác định được tài khoản: câu tiếng Việt cố định, lỗi gốc chỉ vào console, không ném, không ghi', async () => {
    const goc = new Error('TypeError: fetch failed')
    mocks.requireOperator.mockRejectedValue(goc)
    expect(await saveBillTemplate(null)).toEqual({ ok: false, error: 'Không xác nhận được tài khoản. Tải lại trang hoặc đăng nhập lại rồi thử.' })
    expect(console.error).toHaveBeenCalledWith(expect.any(String), goc)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('RPC từ chối (câu tiếng Việt của DB) thì giữ nguyên', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'Chỉ chủ quán mới sửa được mẫu hoá đơn' } })
    expect(await saveBillTemplate(null)).toEqual({ ok: false, error: 'Chỉ chủ quán mới sửa được mẫu hoá đơn' })
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
  })

  it('lỗi kỹ thuật hoặc đứt mạng: câu tiếng Việt chung, không ném', async () => {
    const chung = { ok: false, error: 'Không lưu được mẫu hoá đơn. Thử lại sau.' }
    mocks.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } })
    expect(await saveBillTemplate(null)).toEqual(chung)
    mocks.rpc.mockRejectedValue(new Error('fetch failed'))
    expect(await saveBillTemplate(null)).toEqual(chung)
  })
})
