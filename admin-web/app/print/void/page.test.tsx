import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PrintFailed } from '../print-failed'
import PrintVoid from './void-slip'
import PrintVoidPage from './page'

const mocks = vi.hoisted(() => ({ loadVoidSlip: vi.fn(), requirePage: vi.fn(async () => ({ storeId: 'store-1' })), client: {} }))
vi.mock('@/lib/auth/operator', () => ({ requireAdminPageOrRedirect: mocks.requirePage }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => mocks.client) }))
vi.mock('@/lib/print/load-void-slip', () => ({ loadVoidSlip: mocks.loadVoidSlip }))

const slip = { itemName: 'Lạc rang' }
const open = (q: { item?: string; change?: string; reprint?: string }) => PrintVoidPage({ searchParams: Promise.resolve(q) })

describe('trang in phiếu huỷ món ở trình duyệt', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.loadVoidSlip.mockResolvedValue({ ok: true, slip })
  })

  it('huỷ cả dòng: đọc theo món, quán của người đăng nhập; chỉ người có quyền POS', async () => {
    const el = await open({ item: 'i1' })
    expect(mocks.requirePage).toHaveBeenCalledWith('pos')
    expect(mocks.loadVoidSlip).toHaveBeenCalledWith(mocks.client, 'store-1', 'i1', null)
    expect(el.type).toBe(PrintVoid)
    expect(el.props).toEqual({ slip, reprint: false })
  })
  it('huỷ một phần và in lại', async () => {
    const el = await open({ item: 'i1', change: 'c1', reprint: '1' })
    expect(mocks.loadVoidSlip).toHaveBeenCalledWith(mocks.client, 'store-1', 'i1', 'c1')
    expect(el.props).toEqual({ slip, reprint: true })
  })
  it('thiếu mã món, đọc lỗi: PrintFailed', async () => {
    const missing = await open({})
    expect(missing.type).toBe(PrintFailed)
    expect(mocks.loadVoidSlip).not.toHaveBeenCalled()
    mocks.loadVoidSlip.mockResolvedValue({ ok: false, error: 'Món này chưa bị bỏ, không có phiếu huỷ' })
    const failed = await open({ item: 'i1' })
    expect(failed.type).toBe(PrintFailed)
    expect(failed.props).toEqual({ message: 'Món này chưa bị bỏ, không có phiếu huỷ' })
  })
})
