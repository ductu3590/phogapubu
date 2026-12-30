import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_BILL_TEMPLATE } from '@/lib/bill-template'

const mocks = vi.hoisted(() => ({ requireOwner: vi.fn(), from: vi.fn(), rpc: vi.fn(), editor: vi.fn() }))
vi.mock('@/lib/auth/operator', () => ({ requireAdminPageOrRedirect: mocks.requireOwner }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ from: mocks.from, rpc: mocks.rpc }) }))
vi.mock('./template-editor', () => ({ default: (props: unknown) => { mocks.editor(props); return <p>trang chỉnh</p> } }))

const { default: BillTemplateScreen } = await import('./bill-template-screen')

const bang = (rows: Record<string, unknown>) => (ten: string) => {
  const q = { select: () => q, eq: (cot: string, v: string) => { expect(v, `${ten}.${cot}`).toBe('store-1'); return q }, single: async () => rows[ten], maybeSingle: async () => rows[ten] }
  return q
}
const store = { data: { name: 'Yên Garden', address: null, phone: '09' }, error: null }
const settings = (mode: string, printer: string | null) => ({
  data: { mode, stations: [{ id: 'bep', is_pos: false, printer_name: 'X' }, { id: 'quay', is_pos: true, printer_name: printer }] }, error: null,
})
const props = () => mocks.editor.mock.lastCall![0] as Record<string, unknown>
const ve = async () => renderToStaticMarkup(await BillTemplateScreen({}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.requireOwner.mockResolvedValue({ role: 'store_owner', storeId: 'store-1', userId: 'u1' })
  mocks.from.mockImplementation(bang({ stores: store, store_bill_templates: { data: null, error: null } }))
  mocks.rpc.mockResolvedValue(settings('browser', null))
})

describe('màn Mẫu hoá đơn', () => {
  it('chỉ chủ quán vào được', async () => {
    mocks.requireOwner.mockRejectedValue(new Error('NEXT_REDIRECT'))
    await expect(BillTemplateScreen({})).rejects.toThrow('NEXT_REDIRECT')
    expect(mocks.requireOwner).toHaveBeenCalledWith('owner')
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('chưa có mẫu: mẫu gốc, thông tin quán thật', async () => {
    await ve()
    expect(props()).toMatchObject({ store: store.data, initial: DEFAULT_BILL_TEMPLATE, printTest: { mode: 'browser' } })
  })

  it('in qua phần mềm: trạm Quầy; Quầy chưa chọn máy in thì không có trạm', async () => {
    mocks.rpc.mockResolvedValue(settings('agent', 'XP-80'))
    await ve()
    expect(props().printTest).toEqual({ mode: 'agent', stationId: 'quay' })
    mocks.rpc.mockResolvedValue(settings('agent', null))
    await ve()
    expect(props().printTest).toEqual({ mode: 'agent', stationId: null })
  })

  it('không đọc được cài đặt in: coi như in bằng trình duyệt, trang vẫn mở', async () => {
    mocks.rpc.mockRejectedValue(new Error('fetch failed'))
    await ve()
    expect(props().printTest).toEqual({ mode: 'browser' })
  })

  it.each(['store_bill_templates', 'stores'])('không đọc được %s: báo lỗi, KHÔNG bày mẫu gốc (bấm Lưu sẽ đè mất mẫu quán đã chỉnh)', async (hong) => {
    mocks.from.mockImplementation(bang({ stores: store, store_bill_templates: { data: null, error: null }, [hong]: { data: null, error: { message: 'timeout' } } }))
    expect(await ve()).toContain('Không mở được mẫu hoá đơn')
    expect(mocks.editor).not.toHaveBeenCalled()
  })
})
