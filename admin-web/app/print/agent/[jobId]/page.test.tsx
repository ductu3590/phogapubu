import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseBillTemplate } from '@/lib/bill-template'

const mocks = vi.hoisted(() => ({
  adminRpc: vi.fn(),
  adminFrom: vi.fn(),
  userRpc: vi.fn(),
  userFrom: vi.fn(),
  createPrintUserClient: vi.fn(),
  loadOrderSlip: vi.fn(),
  loadVoidSlip: vi.fn(),
  loadDayReport: vi.fn(),
  loadShiftReportSlip: vi.fn(),
  loadBillQrWithClient: vi.fn(),
  loadBillTemplate: vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createAdminClient: () => ({ rpc: mocks.adminRpc, from: mocks.adminFrom }),
}))
vi.mock('@/lib/print/agent-user-client', () => ({ createPrintUserClient: mocks.createPrintUserClient }))
vi.mock('@/lib/print/load-order-slip', () => ({ loadOrderSlip: mocks.loadOrderSlip }))
vi.mock('@/lib/print/load-void-slip', () => ({ loadVoidSlip: mocks.loadVoidSlip }))
vi.mock('@/lib/print/load-day-report', () => ({ loadDayReport: mocks.loadDayReport }))
vi.mock('@/lib/print/load-bill-qr', () => ({ loadBillQrWithClient: mocks.loadBillQrWithClient }))
vi.mock('@/lib/print/load-bill-template', () => ({ loadBillTemplate: mocks.loadBillTemplate }))
vi.mock('@/lib/print/load-shift-report', () => ({ loadShiftReportSlip: mocks.loadShiftReportSlip }))
// PrintReady là client component dùng effect: thay bằng thẻ đánh dấu để kiểm props
vi.mock('./print-ready', () => ({
  default: ({ jobId, error, retryable }: { jobId: string; error?: string; retryable?: boolean }) => (
    <i data-ready={jobId} data-error={error ?? ''} data-retryable={retryable ? '1' : ''} />
  ),
}))

const Page = (await import('./page')).default

const JOB_ID = '11111111-1111-4111-8111-111111111111'
const slip = (items: Array<{ key: string; name: string }>) => ({
  ok: true as const,
  slip: {
    storeName: 'Bia lẩu Bảo Lương', storePhone: null, tableLabel: 'Bàn 5', createdAt: '2026-11-05T10:00:00Z',
    orderNote: null, orderTotal: 120000, sessionTotal: 120000, orderSource: 'customer',
    items: items.map((i) => ({ ...i, menuItemId: null, quantity: 2, price: 60000, note: null, toppings: [], isGift: false })),
  },
})
const render = async (t: string | null = 'tok') =>
  renderToStaticMarkup(await Page({ params: Promise.resolve({ jobId: JOB_ID }), searchParams: Promise.resolve({ t: t ?? undefined }) }))
const job = (over: Record<string, unknown>) => ({
  id: JOB_ID, store_id: 'store-1', kind: 'kitchen_ticket', created_by: 'user-1', station_name: 'Bếp nướng',
  ref: { label: 'x', request: {}, source: 'order:o1', itemKeys: ['k1'] }, ...over,
})

describe('/print/agent/[jobId]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.createPrintUserClient.mockResolvedValue({ rpc: mocks.userRpc, from: mocks.userFrom })
    mocks.adminRpc.mockResolvedValue({ data: job({}), error: null })
    mocks.loadBillQrWithClient.mockResolvedValue(null)
    mocks.loadBillTemplate.mockResolvedValue(parseBillTemplate(null))
  })

  it('token sai: hiện "Phiếu đã hết hạn", có PrintReady error, không đọc đơn', async () => {
    mocks.adminRpc.mockResolvedValue({ data: null, error: null })
    const html = await render('sai')
    expect(html).toContain('Phiếu đã hết hạn')
    expect(html).toContain('data-error="Phiếu đã hết hạn"')
    expect(mocks.createPrintUserClient).not.toHaveBeenCalled()
    expect(mocks.loadOrderSlip).not.toHaveBeenCalled()
  })

  it('thiếu token hoặc jobId không phải uuid: hết hạn, không gọi DB', async () => {
    expect(await render(null)).toContain('Phiếu đã hết hạn')
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ jobId: 'abc' }), searchParams: Promise.resolve({ t: 'x' }) }))
    expect(html).toContain('Phiếu đã hết hạn')
    expect(mocks.adminRpc).not.toHaveBeenCalled()
  })

  it('token sai (RPC trả NULL): hết hạn, KHÔNG retryable', async () => {
    mocks.adminRpc.mockResolvedValue({ data: null, error: null })
    const html = await render()
    expect(html).toContain('data-error="Phiếu đã hết hạn"')
    expect(html).toContain('data-retryable=""')
  })

  it('RPC kiểm token lỗi (mạng/DB): "Không đọc được dữ liệu phiếu" và retryable, khác nhánh NULL', async () => {
    mocks.adminRpc.mockResolvedValue({ data: null, error: { message: 'boom' } })
    const html = await render()
    expect(html).toContain('Không đọc được dữ liệu phiếu')
    expect(html).not.toContain('Phiếu đã hết hạn')
    expect(html).toContain('data-retryable="1"')
    expect(mocks.createPrintUserClient).not.toHaveBeenCalled()
  })

  it('gọi print_job_for_render đúng tham số', async () => {
    mocks.loadOrderSlip.mockResolvedValue(slip([{ key: 'k1', name: 'Bia hơi' }]))
    await render('tok123')
    expect(mocks.adminRpc).toHaveBeenCalledWith('print_job_for_render', { p_job_id: JOB_ID, p_render_token: 'tok123' })
    expect(mocks.createPrintUserClient).toHaveBeenCalledWith('user-1')
    expect(mocks.loadOrderSlip).toHaveBeenCalledWith(expect.anything(), 'store-1', { orderId: 'o1' })
  })

  it('kitchen_ticket chỉ vẽ món trong itemKeys, không có giá, có tên trạm', async () => {
    mocks.loadOrderSlip.mockResolvedValue(slip([{ key: 'k1', name: 'Bia hơi' }, { key: 'k2', name: 'Lẩu cá' }]))
    const html = await render()
    expect(html).toContain('Bia hơi')
    expect(html).not.toContain('Lẩu cá')
    expect(html).not.toContain('60.000')
    expect(html).not.toContain('Tổng phiếu')
    expect(html).toContain('Bếp nướng')
    expect(html).toContain('data-ready="' + JOB_ID + '"')
    expect(html).toContain('data-error=""')
  })

  it('kitchen_ticket mà mọi món đã bị bỏ: lỗi "Các món trên phiếu đã bị bỏ", không vẽ phiếu', async () => {
    mocks.loadOrderSlip.mockResolvedValue(slip([{ key: 'k9', name: 'Món khác' }]))
    const html = await render()
    expect(html).toContain('Các món trên phiếu đã bị bỏ')
    expect(html).toContain('data-error="Các món trên phiếu đã bị bỏ"')
    expect(html).not.toContain('PHIẾU BẾP')
  })

  it('kitchen_ticket nguồn đặt trước đọc theo preorderJobId', async () => {
    mocks.adminRpc.mockResolvedValue({ data: job({ ref: { source: 'preorder:pj1', itemKeys: ['0'] } }), error: null })
    mocks.loadOrderSlip.mockResolvedValue(slip([{ key: '0', name: 'Gà' }]))
    await render()
    expect(mocks.loadOrderSlip).toHaveBeenCalledWith(expect.anything(), 'store-1', { preorderJobId: 'pj1' })
  })

  it('đơn đã huỷ (kitchen_ticket và table_slip): báo lỗi vĩnh viễn, không retryable, không vẽ phiếu', async () => {
    mocks.loadOrderSlip.mockResolvedValue({ ok: false, error: 'Đơn đã huỷ' })
    for (const kind of ['kitchen_ticket', 'table_slip']) {
      mocks.adminRpc.mockResolvedValue({ data: job({ kind, ref: { source: 'order:o1', itemKeys: ['k1'] } }), error: null })
      const html = await render()
      expect(html).toContain('data-error="Đơn đã huỷ"')
      expect(html).toContain('data-retryable=""')
      expect(html).not.toContain('PHIẾU BẾP')
      expect(html).not.toContain('☐')
    }
  })

  it('loadOrderSlip lỗi đọc tạm thời: câu riêng + retryable (không lộ lỗi kỹ thuật)', async () => {
    mocks.loadOrderSlip.mockResolvedValue({ ok: false, error: 'fetch failed', transient: true })
    const html = await render()
    expect(html).toContain('data-error="Không đọc được dữ liệu phiếu"')
    expect(html).toContain('data-retryable="1"')
    expect(html).not.toContain('fetch failed')
  })

  it('đơn không đọc được: hiện lỗi từ loadOrderSlip', async () => {
    mocks.loadOrderSlip.mockResolvedValue({ ok: false, error: 'Không tìm thấy đơn của quán này.' })
    const html = await render()
    expect(html).toContain('Không tìm thấy đơn của quán này.')
    expect(html).toContain('data-error="Không tìm thấy đơn của quán này."')
  })

  it('table_slip vẽ phiếu bàn có giá', async () => {
    mocks.adminRpc.mockResolvedValue({ data: job({ kind: 'table_slip', ref: { source: 'order:o1' } }), error: null })
    mocks.loadOrderSlip.mockResolvedValue(slip([{ key: 'k1', name: 'Bia hơi' }, { key: 'k2', name: 'Lẩu cá' }]))
    const html = await render()
    expect(html).toContain('☐ Bia hơi')
    expect(html).toContain('☐ Lẩu cá')
    expect(html).toContain('120.000')
    expect(html).not.toContain('PHIẾU BẾP')
  })

  it('phiếu in lại (request.reprint hoặc retried) có chữ IN LẠI, cả phiếu bếp lẫn phiếu bàn; phiếu đầu thì không', async () => {
    mocks.loadOrderSlip.mockResolvedValue(slip([{ key: 'k1', name: 'Bia hơi' }]))
    const cases: Array<[string, Record<string, unknown>, boolean]> = [
      ['kitchen_ticket', { source: 'order:o1', itemKeys: ['k1'], request: { reprint: true } }, true],
      ['kitchen_ticket', { source: 'order:o1', itemKeys: ['k1'], retried: true }, true],
      ['kitchen_ticket', { source: 'order:o1', itemKeys: ['k1'], request: {} }, false],
      ['table_slip', { source: 'order:o1', request: { reprint: true } }, true],
      ['table_slip', { source: 'order:o1', retried: true }, true],
      ['table_slip', { source: 'order:o1' }, false],
    ]
    for (const [kind, ref, expected] of cases) {
      mocks.adminRpc.mockResolvedValue({ data: job({ kind, ref }), error: null })
      const html = await render()
      expect(html.includes('IN LẠI'), `${kind} ${JSON.stringify(ref)}`).toBe(expected)
    }
  })

  it('phiếu bếp ghi tên người gọi', async () => {
    const res = slip([{ key: 'k1', name: 'Bia hơi' }])
    mocks.loadOrderSlip.mockResolvedValue({ ...res, slip: { ...res.slip, orderSource: 'staff', callerName: 'Lan' } })
    expect(await render()).toContain('NV: Lan')
  })

  it('bill không có khối no-print', async () => {
    mocks.adminRpc.mockResolvedValue({ data: job({ kind: 'bill', ref: { request: { kind: 'bill', sessionIds: ['s1'] } } }), error: null })
    mocks.userRpc.mockResolvedValue({
      data: {
        store: { name: 'Quán', address: null, phone: null }, printed_at: '2026-11-05T10:00:00Z', grand_total: 100000,
        sessions: [{ session_id: 's1', opened_at: '2026-11-05T09:00:00Z', is_open_ordering: false, tables: 'Bàn 5', subtotal: 100000,
          items: [{ name: 'Bia hơi', quantity: 1, price: 100000, line_total: 100000 }] }],
      },
      error: null,
    })
    const html = await render()
    expect(mocks.userRpc).toHaveBeenCalledWith('get_sessions_bill', { p_session_ids: ['s1'] })
    expect(html).toContain('HOÁ ĐƠN')
    expect(html).not.toContain('no-print')
  })

  describe('bill: VietQR', () => {
    const qr = {
      payload: '00020101021238570010A00000072701270006970436011300110012345670208QRIBFTTA530370454061550005802VN62170813BAN 12 A1B2C363047A8C',
      amount: 100000, memo: 'BAN 5 A1B2C3', bankName: 'Vietcombank', accountNumber: '0011001234567', accountName: 'DO DUC TU',
    }
    const billData = () => ({
      store: { name: 'Quán', address: null, phone: null }, printed_at: '2026-11-05T10:00:00Z', grand_total: 100000,
      sessions: [{ session_id: 's1', opened_at: '2026-11-05T09:00:00Z', is_open_ordering: false, tables: 'Bàn 5', subtotal: 100000,
        items: [{ name: 'Bia hơi', quantity: 1, price: 100000, line_total: 100000 }] }],
    })
    beforeEach(() => {
      mocks.adminRpc.mockResolvedValue({ data: job({ kind: 'bill', ref: { request: { kind: 'bill', sessionIds: ['s1'] } } }), error: null })
      mocks.userRpc.mockResolvedValue({ data: billData(), error: null })
    })
    it('bill chưa thu: có QR, đọc đúng quán + phiên của job', async () => {
      mocks.loadBillQrWithClient.mockResolvedValue(qr)
      const html = await render()
      expect(html).toContain('<svg')
      expect(html).toContain('0011001234567')
      expect(mocks.loadBillQrWithClient.mock.calls[0].slice(1)).toEqual(['store-1', ['s1']])
    })
    it('bill đã thu (loader trả null): không có QR', async () => {
      mocks.loadBillQrWithClient.mockResolvedValue(null)
      const html = await render()
      expect(html).toContain('HOÁ ĐƠN')
      expect(html).not.toContain('<svg')
    })
    it('đọc QR lỗi (loader trả null, không ném): vẫn in bill', async () => {
      mocks.loadBillQrWithClient.mockResolvedValue(null)
      const html = await render()
      expect(html).toContain('HOÁ ĐƠN')
      expect(html).toContain('Bia hơi')
      expect(html).toContain('data-error=""')
    })
  })

  const mauRieng = parseBillTemplate({ blocks: [{ id: 'footer', text: 'Mẫu riêng của quán' }] })
  it('bill: vẽ theo mẫu của job.store_id, đọc bằng client của người tạo phiếu', async () => {
    mocks.adminRpc.mockResolvedValue({ data: job({ kind: 'bill', ref: { request: { kind: 'bill', sessionIds: ['s1'] } } }), error: null })
    mocks.userRpc.mockResolvedValue({
      data: { store: { name: 'Quán', address: null, phone: null }, printed_at: '2026-11-05T10:00:00Z', grand_total: 0, sessions: [] },
      error: null,
    })
    mocks.loadBillTemplate.mockResolvedValue(mauRieng)
    expect(await render()).toContain('Mẫu riêng của quán')
    expect(mocks.loadBillTemplate).toHaveBeenCalledWith({ rpc: mocks.userRpc, from: mocks.userFrom }, 'store-1')
  })

  it('test: phiếu in thử của phần mềm in cũng theo mẫu của job.store_id', async () => {
    mocks.adminRpc.mockResolvedValue({ data: job({ kind: 'test', ref: {} }), error: null })
    mocks.userFrom.mockReturnValue({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { name: 'Quán', address: null, phone: null }, error: null }) }) }),
    })
    mocks.loadBillTemplate.mockResolvedValue(mauRieng)
    const html = await render()
    expect(html).toContain('PHIẾU IN THỬ')
    expect(html).toContain('Mẫu riêng của quán')
    expect(mocks.loadBillTemplate).toHaveBeenCalledWith({ rpc: mocks.userRpc, from: mocks.userFrom }, 'store-1')
  })

  it('bill: đọc mẫu chạy song song, không đợi bill xong mới đọc', async () => {
    mocks.adminRpc.mockResolvedValue({ data: job({ kind: 'bill', ref: { request: { kind: 'bill', sessionIds: ['s1'] } } }), error: null })
    let xong!: (v: unknown) => void
    mocks.userRpc.mockReturnValue(new Promise((r) => { xong = r }))
    const cho = render()
    await vi.waitFor(() => expect(mocks.loadBillTemplate).toHaveBeenCalled())
    xong({ data: null, error: { message: 'boom' } })
    expect(await cho).toContain('Không đọc được dữ liệu phiếu')
  })

  it('in thử: đọc mẫu chạy song song, không đợi đọc quán xong mới đọc', async () => {
    mocks.adminRpc.mockResolvedValue({ data: job({ kind: 'test', ref: {} }), error: null })
    let xong!: (v: unknown) => void
    const cho1 = new Promise((r) => { xong = r })
    mocks.userFrom.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: () => cho1 }) }) })
    const cho = render()
    await vi.waitFor(() => expect(mocks.loadBillTemplate).toHaveBeenCalled())
    xong({ data: null, error: { message: 'boom' } })
    expect(await cho).toContain('Không đọc được dữ liệu phiếu')
  })

  it('RPC đọc bill lỗi: "Không đọc được dữ liệu phiếu", retryable, không vẽ phiếu', async () => {
    mocks.adminRpc.mockResolvedValue({ data: job({ kind: 'bill', ref: { request: { kind: 'bill', sessionIds: ['s1'] } } }), error: null })
    mocks.userRpc.mockResolvedValue({ data: null, error: { message: 'timeout' } })
    const html = await render()
    expect(html).toContain('data-error="Không đọc được dữ liệu phiếu"')
    expect(html).toContain('data-retryable="1"')
    expect(html).not.toContain('HOÁ ĐƠN')
  })

  it('day_report: dùng loadDayReport, autoPrint tắt', async () => {
    mocks.adminRpc.mockResolvedValue({ data: job({ kind: 'day_report', ref: { request: { kind: 'day_report', date: '2026-11-05' } } }), error: null })
    mocks.adminFrom.mockReturnValue({
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { display_name: 'Lan', role: 'store_cashier' }, error: null }) }) }) }),
    })
    mocks.loadDayReport.mockResolvedValue({
      ok: true,
      props: {
        storeName: 'Quán', date: '2026-11-05', rangeLabel: '05:00 05/11 – 05:00 06/11', printedAt: '2026-11-05T15:00:00Z', printedBy: 'Lan · Thu ngân',
        totals: { revenue: 1, cash: 1, bank: 0, other: 0, billsCount: 1 },
        summary: { waitingCount: 0, waitingTotal: 0, cancelledCount: 0, cancelledTotal: 0, giftCount: 0, giftTotal: 0, voidCount: 0, voidTotal: 0, quantityChangeCount: 0, discountTotal: 0, billDiscountTotal: 0 },
      },
    })
    const html = await render()
    expect(html).toContain('BÁO CÁO CUỐI NGÀY')
    expect(html).toContain('05:00 05/11 – 05:00 06/11')
    expect(html).not.toContain('no-print')
    expect(mocks.loadDayReport.mock.calls[0][1]).toBe('store-1')
    expect(mocks.loadDayReport.mock.calls[0][2]).toBe('2026-11-05')
    expect(mocks.loadDayReport.mock.calls[0][3]).toBe('Lan · Thu ngân')
  })

  it('day_report: loadDayReport lỗi tạm thời thì retryable; lỗi vĩnh viễn (ngày sai) thì không', async () => {
    mocks.adminRpc.mockResolvedValue({ data: job({ kind: 'day_report', ref: { request: { kind: 'day_report', date: '2026-11-05' } } }), error: null })
    mocks.adminFrom.mockReturnValue({
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { display_name: 'Lan', role: 'store_cashier' }, error: null }) }) }) }),
    })
    mocks.loadDayReport.mockResolvedValue({ ok: false, error: 'rpc lỗi', transient: true })
    let html = await render()
    expect(html).toContain('data-error="Không đọc được dữ liệu phiếu"')
    expect(html).toContain('data-retryable="1"')
    mocks.loadDayReport.mockResolvedValue({ ok: false, error: 'Ngày báo cáo không hợp lệ' })
    html = await render()
    expect(html).toContain('data-error="Ngày báo cáo không hợp lệ"')
    expect(html).toContain('data-retryable=""')
  })

  it('test: quán không đọc được (lỗi DB) thì retryable', async () => {
    mocks.adminRpc.mockResolvedValue({ data: job({ kind: 'test', ref: {} }), error: null })
    mocks.userFrom.mockReturnValue({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: 'down' } }) }) }),
    })
    const html = await render()
    expect(html).toContain('data-error="Không đọc được dữ liệu phiếu"')
    expect(html).toContain('data-retryable="1"')
    expect(html).not.toContain('PHIẾU IN THỬ')
  })

  it('test: quán không tồn tại (store null, không lỗi): báo lỗi KHÔNG retryable, không in tên rỗng', async () => {
    mocks.adminRpc.mockResolvedValue({ data: job({ kind: 'test', ref: {} }), error: null })
    mocks.userFrom.mockReturnValue({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
    })
    const html = await render()
    expect(html).toContain('data-error="Không tìm thấy quán"')
    expect(html).toContain('data-retryable=""')
    expect(html).not.toContain('PHIẾU IN THỬ')
  })

  it('test: PHIẾU IN THỬ, không có no-print', async () => {
    mocks.adminRpc.mockResolvedValue({ data: job({ kind: 'test', ref: {} }), error: null })
    mocks.userFrom.mockReturnValue({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { name: 'Quán A', address: null, phone: null }, error: null }) }) }),
    })
    const html = await render()
    expect(html).toContain('PHIẾU IN THỬ')
    expect(html).not.toContain('no-print')
  })

  describe('shift_report', () => {
    const shiftJob = () => job({ kind: 'shift_report', ref: { request: { kind: 'shift_report', shiftId: 'sh1' } } })
    const opRow = () => mocks.adminFrom.mockReturnValue({
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { display_name: 'Lan', role: 'store_cashier' }, error: null }) }) }) }),
    })
    const props = {
      report: {
        id: 'sh1', storeId: 'store-1', status: 'closed', openedAt: '2026-11-09T01:00:00Z', closedAt: '2026-11-09T15:30:00Z',
        openedByName: 'Lan', closedByName: 'Tú', openingCash: 500000, openNote: null, closeNote: null, cashSales: 1, bankSales: 0,
        cashReceipts: 0, cashPayments: 0, debtCash: 0, expectedCash: 500001, countedCash: 500001, difference: 0, billsCount: 1,
        carriedDays: 1, continuedAt: null, continuedByName: null, entries: [],
      },
      storeName: 'Yên Garden', printedAt: '2026-11-09T15:35:00Z', printedBy: 'Lan · Thu ngân', debt: null,
    }
    it('vẽ phiếu bàn giao ca, không có no-print, đọc đúng quán của job, không dựng client JWT', async () => {
      mocks.adminRpc.mockResolvedValue({ data: shiftJob(), error: null })
      opRow()
      mocks.loadShiftReportSlip.mockResolvedValue({ ok: true, props })
      const html = await render()
      expect(html).toContain('PHIẾU BÀN GIAO CA')
      expect(html).not.toContain('no-print')
      expect(mocks.loadShiftReportSlip.mock.calls[0].slice(1, 4)).toEqual(['store-1', 'sh1', 'Lan · Thu ngân'])
      expect(mocks.createPrintUserClient).not.toHaveBeenCalled()
    })
    it('loader từ chối (ca quán khác / chưa đóng): lỗi, không vẽ số tiền', async () => {
      mocks.adminRpc.mockResolvedValue({ data: shiftJob(), error: null })
      opRow()
      mocks.loadShiftReportSlip.mockResolvedValue({ ok: false, error: 'Không tìm thấy ca của quán này' })
      const html = await render()
      expect(html).toContain('data-error="Không tìm thấy ca của quán này"')
      expect(html).not.toContain('PHIẾU BÀN GIAO CA')
      expect(html).toContain('data-retryable=""')
    })
    it('loader lỗi tạm thời: retryable; thiếu shiftId: lỗi', async () => {
      mocks.adminRpc.mockResolvedValue({ data: shiftJob(), error: null })
      opRow()
      mocks.loadShiftReportSlip.mockResolvedValue({ ok: false, error: 'down', transient: true })
      expect(await render()).toContain('data-retryable="1"')
      mocks.adminRpc.mockResolvedValue({ data: job({ kind: 'shift_report', ref: {} }), error: null })
      expect(await render()).toContain('Phiếu thiếu mã ca')
    })
  })

  describe('void_slip', () => {
    const request = { kind: 'void_slip', orderItemId: 'i1', changeId: null }
    const voidJob = (ref: Record<string, unknown> = { request }) =>
      mocks.adminRpc.mockResolvedValue({ data: job({ kind: 'void_slip', ref }), error: null })
    beforeEach(() => mocks.loadVoidSlip.mockResolvedValue({
      ok: true,
      slip: {
        eventKey: 'item:i1:1', menuItemId: 'm1', tableLabel: 'Bàn 5', itemName: 'Lạc rang', toppings: [], quantity: 1, reason: 'Hết hàng',
        requestedByName: 'Lan', decidedByName: 'Thu', at: '2026-12-29T03:05:00Z',
      },
    }))

    it('vẽ phiếu huỷ có tên trạm, đọc bằng danh nghĩa người tạo phiếu và đúng quán của job', async () => {
      voidJob()
      const html = await render()
      expect(html).toContain('HUỶ MÓN · Bếp nướng')
      expect(html).toContain('Lạc rang ×1')
      expect(html).not.toContain('IN LẠI')
      expect(html).toContain('data-error=""')
      expect(mocks.createPrintUserClient).toHaveBeenCalledWith('user-1')
      expect(mocks.loadVoidSlip.mock.calls[0].slice(1)).toEqual(['store-1', 'i1', null])
      voidJob({ request: { ...request, changeId: 'c1' } })
      await render()
      expect(mocks.loadVoidSlip.mock.calls[1].slice(1)).toEqual(['store-1', 'i1', 'c1'])
    })
    it('in lại (reprint) hoặc thử lại phiếu lỗi (retried): có chữ IN LẠI', async () => {
      for (const ref of [{ request: { ...request, reprint: true } }, { request, retried: true }]) {
        voidJob(ref)
        expect(await render()).toContain('IN LẠI')
      }
    })
    it('món đã khôi phục: lỗi vĩnh viễn; lỗi đọc tạm thời: thử lại được; thiếu mã món: lỗi', async () => {
      voidJob()
      mocks.loadVoidSlip.mockResolvedValue({ ok: false, error: 'Món này chưa bị bỏ, không có phiếu huỷ' })
      let html = await render()
      expect(html).toContain('data-error="Món này chưa bị bỏ, không có phiếu huỷ"')
      expect(html).toContain('data-retryable=""')
      mocks.loadVoidSlip.mockResolvedValue({ ok: false, error: 'x', transient: true })
      expect(await render()).toContain('data-retryable="1"')
      voidJob({})
      html = await render()
      expect(html).toContain('data-error="Phiếu thiếu mã món huỷ"')
    })
  })

  it('lỗi bất ngờ (vd thiếu secret) trả lỗi, không ném; coi là retryable', async () => {
    mocks.createPrintUserClient.mockRejectedValue(new Error('Thiếu SUPABASE_JWT_SECRET'))
    const html = await render()
    expect(html).toContain('Thiếu SUPABASE_JWT_SECRET')
    expect(html).toContain('data-retryable="1"')
  })
})
