import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_BILL_TEMPLATE, parseBillTemplate } from '@/lib/bill-template'

const mocks = vi.hoisted(() => ({ operator: vi.fn(), bill: vi.fn(), qr: vi.fn(), template: vi.fn(), client: {} }))
vi.mock('@/lib/auth/operator', () => ({ requireStaffAreaOrRedirect: mocks.operator }))
vi.mock('@/lib/actions/table-session', () => ({ getSessionsBill: mocks.bill }))
vi.mock('@/lib/print/load-bill-qr', () => ({ loadBillQr: mocks.qr }))
vi.mock('@/lib/print/load-bill-template', () => ({ loadBillTemplate: mocks.template }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => mocks.client }))

const Page = (await import('./page')).default
const open = () => Page({ searchParams: Promise.resolve({ ids: 's1,s2' }) })
const mau = parseBillTemplate({ blocks: [{ id: 'footer', text: 'Mẫu riêng' }] })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.operator.mockResolvedValue({ storeId: 'store-1', role: 'store_staff' })
  mocks.bill.mockResolvedValue({ ok: true, bill: { sessions: [] } })
  mocks.qr.mockResolvedValue(null)
  mocks.template.mockResolvedValue(mau)
})

describe('/print/bill', () => {
  it('in theo mẫu của quán người đăng nhập', async () => {
    const el = await open()
    expect(el.props.template).toBe(mau)
    expect(mocks.template).toHaveBeenCalledWith(mocks.client, 'store-1')
  })

  it('đọc mẫu chạy song song: không đợi bill và QR xong mới đọc', async () => {
    let xong!: (v: unknown) => void
    mocks.bill.mockReturnValue(new Promise((r) => { xong = r }))
    mocks.template.mockResolvedValue(DEFAULT_BILL_TEMPLATE)
    const cho = open()
    await vi.waitFor(() => expect(mocks.template).toHaveBeenCalled())
    xong({ ok: true, bill: { sessions: [] } })
    expect((await cho).props.template).toBe(DEFAULT_BILL_TEMPLATE)
  })
})
