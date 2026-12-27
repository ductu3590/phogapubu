import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PrintFailed } from '../print-failed'
import PrintOrder from './print-order'
import PrintOrderPage from './page'

const mocks = vi.hoisted(() => ({ loadOrderSlip: vi.fn() }))
vi.mock('@/lib/auth/operator', () => ({ requireAdminPageOrRedirect: vi.fn(async () => ({ storeId: 'store-1' })) }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => ({})) }))
vi.mock('@/lib/print/load-order-slip', () => ({ loadOrderSlip: mocks.loadOrderSlip }))

const slip = { tableLabel: 'Bàn 1', items: [{ key: 'i1' }] }
const open = (q: { id?: string; job?: string; slip?: string; reprint?: string }) =>
  PrintOrderPage({ searchParams: Promise.resolve(q) })

describe('trang in đơn ở trình duyệt', () => {
  beforeEach(() => mocks.loadOrderSlip.mockResolvedValue({ ok: true, slip }))

  it('mặc định: đủ hai liên, không đóng dấu in lại', async () => {
    const el = await open({ id: 'o1' })
    expect(el.type).toBe(PrintOrder)
    expect(el.props).toEqual({ slip, kitchenOnly: false })
  })
  it('slip=kitchen và reprint=1: một liên, đánh dấu in lại', async () => {
    const el = await open({ id: 'o1', slip: 'kitchen', reprint: '1' })
    expect(el.props).toEqual({ slip: { ...slip, preorderPrintKind: 'reprint' }, kitchenOnly: true })
  })
  it('hết món: PrintFailed, không in tờ trắng', async () => {
    mocks.loadOrderSlip.mockResolvedValue({ ok: true, slip: { ...slip, items: [] } })
    const el = await open({ id: 'o1' })
    expect(el.type).toBe(PrintFailed)
    expect(el.props).toEqual({ message: 'Đơn không còn món để in' })
  })
  it('lỗi đọc đơn và thiếu mã đơn cũng qua PrintFailed', async () => {
    mocks.loadOrderSlip.mockResolvedValue({ ok: false, error: 'Đơn đã huỷ' })
    expect((await open({ id: 'o1' })).props).toEqual({ message: 'Đơn đã huỷ' })
    const missing = await open({})
    expect(missing.type).toBe(PrintFailed)
    expect(missing.props).toEqual({ message: 'Thiếu mã đơn.' })
  })
})
