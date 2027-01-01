import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import QRCode from 'qrcode'
import { VIETQR_QUIET_ZONE } from '@/components/vietqr-code'
import PrintBill, { QR_PRINT_MM, billDiscountError, billDiscountLabel, LOI_GIAM_GIA_IN } from './print-bill'
import { buildTestBill } from '@/lib/print/test-bill'
import { DEFAULT_BILL_TEMPLATE, moveBlock, parseBillTemplate, type BillTemplate, type BlockId } from '@/lib/bill-template'

const now = new Date('2026-10-09T12:00:00.000Z')
const store = { name: 'Bia lẩu Bảo Lương', address: '236 Bảo Lương, Ngã 5 Bảo Lương, P. Yên Bái, Lào Cai', phone: '0826325523' }

describe('PrintBill (PA-5)', () => {
  it('mig 112a — in lại bill đã thu: từng khoản, khách đưa, tiền thối', () => {
    const bill = { ...buildTestBill(store, now), payments: [{ instrument: 'cash' as const, amount: 400_000 }, { instrument: 'bank' as const, amount: 600_000 }], cash_given: 500_000, change_amount: 100_000 }
    const html = renderToStaticMarkup(<PrintBill bill={bill} />)
    for (const t of ['Tiền mặt', 'Chuyển khoản', 'Khách đưa', 'Tiền thối', '600.000']) expect(html).toContain(t)
    expect(html.indexOf('ĐÃ THANH TOÁN')).toBeGreaterThan(html.indexOf('HOÁ ĐƠN'))
    expect(html.indexOf('ĐÃ THANH TOÁN')).toBeLessThan(html.indexOf('Món mẫu 1'))
    expect(renderToStaticMarkup(<PrintBill bill={bill} testMode />)).not.toContain('ĐÃ THANH TOÁN')
  })

  it('mig 112a — bill chưa thu: không có dòng khoản', () => {
    const html = renderToStaticMarkup(<PrintBill bill={buildTestBill(store, now)} />)
    expect(html).not.toContain('Khách đưa')
    expect(html).not.toContain('Tiền thối')
    expect(html).not.toContain('ĐÃ THANH TOÁN')
  })

  it('hoá đơn thường: tiêu đề HOÁ ĐƠN, có lời cảm ơn, in địa chỉ', () => {
    const html = renderToStaticMarkup(<PrintBill bill={buildTestBill(store, now)} />)
    expect(html).toContain('HOÁ ĐƠN')
    expect(html).not.toContain('PHIẾU IN THỬ')
    expect(html).toContain('Cảm ơn quý khách')
    expect(html).toContain('236 Bảo Lương, Ngã 5 Bảo Lương')
  })

  it('in thử: tiêu đề PHIẾU IN THỬ, ghi rõ không phải hoá đơn, bỏ lời cảm ơn', () => {
    const html = renderToStaticMarkup(<PrintBill bill={buildTestBill(store, now)} testMode />)
    expect(html).toContain('PHIẾU IN THỬ')
    expect(html).not.toContain('>HOÁ ĐƠN<')
    expect(html).toContain('Không phải hoá đơn — không tạo đơn')
    expect(html).not.toContain('Cảm ơn quý khách')
    expect(html).toContain('236 Bảo Lương, Ngã 5 Bảo Lương')
    expect(html).toContain('ĐT: 0826325523')
    expect(html).toContain('200.000')
  })

  it('quán chưa có địa chỉ/SĐT → không có dòng trống, không có "ĐT:"', () => {
    const html = renderToStaticMarkup(<PrintBill bill={buildTestBill({ name: 'Quán A', address: ' ', phone: '' }, now)} testMode />)
    expect(html).not.toContain('ĐT:')
    expect(html).not.toMatch(/class="diachi"/)
  })

  it('bill khách: món bỏ KHÔNG in, món tặng in 0đ, mục Điều chỉnh số lượng còn, không in lý do nào', () => {
    const bill = buildTestBill(store, now)
    bill.sessions[0].items.push(
      { name: 'Bia hơi (Cốc) + Đá', quantity: 4, price: 10000, line_total: 40000 },
      { name: 'Nem chua', quantity: 1, price: 0, line_total: 0, is_gift: false, void_type: 'cancelled', void_reason: 'Bếp báo hết món' },
      { name: 'Lạc rang', quantity: 2, price: 0, line_total: 0, is_gift: true, void_type: 'gift', void_reason: 'Khách quen' },
    )
    bill.sessions[0].qty_changes = [
      { name: 'Bia hơi (Cốc)', old_quantity: 6, new_quantity: 4, reason: 'Nhân viên bấm nhầm', changed_at: now.toISOString() },
    ]
    const html = renderToStaticMarkup(<PrintBill bill={bill} />)
    expect(html).not.toContain('Nem chua')
    expect(html).not.toContain('BỎ')
    // Món đã bị bỏ hẳn thì dòng điều chỉnh số lượng cũ của nó cũng không in.
    bill.sessions[0].qty_changes!.push({ name: 'Nem chua', old_quantity: 3, new_quantity: 1, reason: 'x', changed_at: now.toISOString() })
    const again = renderToStaticMarkup(<PrintBill bill={bill} />)
    expect(again).not.toContain('Nem chua')
    expect(again).toContain('Bia hơi (Cốc): 6 → 4')
    expect(html).toContain('2 × TẶNG')
    expect(html).toContain('Điều chỉnh số lượng:')
    expect(html).toContain('Bia hơi (Cốc): 6 → 4')
    for (const lyDo of ['Bếp báo hết món', 'Khách quen', 'Nhân viên bấm nhầm']) expect(html).not.toContain(lyDo)
  })

  it('địa chỉ dài được phép xuống dòng', () => {
    const html = renderToStaticMarkup(<PrintBill bill={buildTestBill(store, now)} />)
    expect(html).toContain('.diachi { overflow-wrap: anywhere; }')
    expect(html).toMatch(/class="diachi"/)
  })

  it('2026-10-12: chân hoá đơn có dòng giới thiệu MEVO (không logo) và mevo.vn; có tổng số món + thời gian ngồi', () => {
    const bill = buildTestBill(store, now)
    bill.sessions[0].opened_at = new Date(now.getTime() - 80 * 60000).toISOString()
    const html = renderToStaticMarkup(<PrintBill bill={bill} />)
    expect(html).not.toContain('<img')
    expect(html).toContain('MEVO · Menu Evolution')
    expect(html).toContain('mevo.vn')
    expect(html).toContain('Tổng số món')
    expect(html).toContain('Ngồi 1g 20p')
  })
  it('GG-1: bill có giảm giá in Tổng tiền hàng, Giảm giá (10%) -15.500 và Khách cần trả (đã trừ)', () => {
    const bill = buildTestBill(store, now)
    bill.sessions[0].subtotal = 155000
    bill.sessions[0].discount = 15500
    bill.sessions[0].discount_label = '10%'
    bill.grand_total = 139500
    bill.grand_discount = 15500
    const html = renderToStaticMarkup(<PrintBill bill={bill} />)
    expect(html).toContain('Tổng tiền hàng')
    expect(html).toContain('155.000')
    expect(html).toContain('Giảm giá (10%)')
    expect(html).toContain('-15.500')
    expect(html).toContain('Khách cần trả')
    expect(html).toContain('139.500đ')
  })

  it('GG-1: giảm giá VNĐ (không nhãn %) vẫn in dòng Giảm giá', () => {
    const bill = buildTestBill(store, now)
    bill.sessions[0].discount = 20000
    bill.grand_total = 180000
    bill.grand_discount = 20000
    const html = renderToStaticMarkup(<PrintBill bill={bill} />)
    expect(html).toContain('Giảm giá')
    expect(html).not.toContain('Giảm giá (')
    expect(html).toContain('-20.000')
    expect(html).toContain('200.000')
    expect(html).toContain('180.000đ')
  })

  it('GG-1: không giảm giá (hoặc server cũ không trả trường) → không có chữ "Giảm giá"', () => {
    const bill = buildTestBill(store, now)
    expect(renderToStaticMarkup(<PrintBill bill={bill} />)).not.toContain('Giảm giá')
    bill.sessions[0].discount = 0
    bill.sessions[0].discount_label = null
    bill.grand_discount = 0
    const html = renderToStaticMarkup(<PrintBill bill={bill} />)
    expect(html).not.toContain('Giảm giá')
    expect(html).toContain('TỔNG CỘNG')
  })

  it('GG-1: gộp nhiều mâm — grand_discount thiếu thì cộng discount từng mâm', () => {
    const bill = buildTestBill(store, now)
    bill.sessions.push({ ...bill.sessions[0], session_id: 'm2', tables: 'Bàn mẫu 2', discount: 5000, discount_label: null })
    bill.sessions[0].discount = 10000
    bill.grand_total = 400000 - 15000
    const html = renderToStaticMarkup(<PrintBill bill={bill} />)
    expect(html).toContain('-15.000')
    expect(html).toContain('385.000đ')
  })

  it('M2: giảm giá một mâm lớn hơn tiền hàng → báo lỗi, KHÔNG in hoá đơn', () => {
    const bill = buildTestBill(store, now)
    bill.sessions[0].subtotal = 50000
    bill.sessions[0].discount = 80000
    bill.grand_discount = 80000
    bill.grand_total = -30000
    const html = renderToStaticMarkup(<PrintBill bill={bill} />)
    expect(html).toContain('Giảm giá lớn hơn tiền hàng — sửa lại giảm giá ở POS')
    expect(html).toContain('role="alert"')
    expect(html).not.toContain('HOÁ ĐƠN')
    expect(html).not.toContain('Khách cần trả')
    expect(html).not.toContain('TỔNG CỘNG')
  })

  it('M2: grand_discount lớn hơn tổng tiền hàng (dù từng mâm không thiếu trường) → báo lỗi', () => {
    const bill = buildTestBill(store, now)
    const sub = bill.sessions[0].subtotal
    bill.grand_discount = sub + 1
    bill.grand_total = 0
    expect(billDiscountError(bill)).toBe(LOI_GIAM_GIA_IN)
    expect(renderToStaticMarkup(<PrintBill bill={bill} />)).not.toContain('Khách cần trả')
  })

  it('M2: giảm giá bằng đúng tiền hàng vẫn in (0đ hợp lệ)', () => {
    const bill = buildTestBill(store, now)
    const sub = bill.sessions[0].subtotal
    bill.sessions[0].discount = sub
    bill.grand_discount = sub
    bill.grand_total = 0
    expect(billDiscountError(bill)).toBeNull()
    expect(renderToStaticMarkup(<PrintBill bill={bill} />)).toContain('Khách cần trả')
  })

  it('M4: gộp mâm 10% với mâm KHÔNG giảm → in "Giảm giá" trơn, không "(10%)"', () => {
    const bill = buildTestBill(store, now)
    bill.sessions.push({ ...bill.sessions[0], session_id: 'm2', tables: 'Bàn mẫu 2', discount: 0, discount_label: null })
    bill.sessions[0].discount = 20000
    bill.sessions[0].discount_label = '10%'
    bill.grand_discount = 20000
    bill.grand_total = 2 * bill.sessions[1].subtotal - 20000
    const html = renderToStaticMarkup(<PrintBill bill={bill} />)
    expect(html).toContain('Giảm giá')
    expect(html).not.toContain('Giảm giá (')
  })

  it('M4: gộp mâm 10% với mâm 5% → nhãn trơn; mọi mâm cùng 10% → "(10%)"', () => {
    const bill = buildTestBill(store, now)
    bill.sessions.push({ ...bill.sessions[0], session_id: 'm2', tables: 'Bàn mẫu 2', discount: 10000, discount_label: '5%' })
    bill.sessions[0].discount = 20000
    bill.sessions[0].discount_label = '10%'
    expect(billDiscountLabel(bill)).toBe('')
    bill.sessions[1].discount_label = '10%'
    expect(billDiscountLabel(bill)).toBe('10%')
    bill.sessions[1].discount = 0
    expect(billDiscountLabel(bill)).toBe('')
  })
})

describe('PrintBill — autoPrint', () => {
  it('autoPrint=false: không vẽ khối .no-print (phần mềm in tự in, không cần nút In lại)', () => {
    const html = renderToStaticMarkup(<PrintBill bill={buildTestBill(store, now)} autoPrint={false} />)
    expect(html).not.toContain('no-print')
    expect(html).toContain('HOÁ ĐƠN')
  })
  it('mặc định vẫn có nút In lại', () => {
    expect(renderToStaticMarkup(<PrintBill bill={buildTestBill(store, now)} />)).toContain('no-print')
  })
})

const qr = { payload: '00020101021238570010A00000072701270006970436011300110012345670208QRIBFTTA530370454061550005802VN62170813BAN 12 A1B2C363047A8C',
  amount: 155000, memo: 'BAN 12 A1B2C3', bankName: 'Vietcombank', accountNumber: '0011001234567', accountName: 'DO DUC TU' }

describe('VietQR trên tờ in', () => {
  it('có QR ngay trong HTML lần đầu, kèm số tiền và tài khoản', () => {
    const html = renderToStaticMarkup(<PrintBill bill={buildTestBill(store, now)} qr={qr} />)
    expect(html).toContain('<svg')
    expect(html).toContain(`width="${QR_PRINT_MM}mm"`)
    expect(html).toContain('Chuyển khoản 155.000đ')
    expect(html).toContain('0011001234567')
    expect(html).toContain('DO DUC TU')
    expect(html).toContain('BAN 12 A1B2C3')
  })
  it('không có QR thì tờ in như cũ', () => {
    const html = renderToStaticMarkup(<PrintBill bill={buildTestBill(store, now)} qr={null} />)
    expect(html).not.toContain('<svg')
    expect(html).not.toContain('Chuyển khoản')
  })
  it('phiếu in thử không bao giờ có QR', () => {
    expect(renderToStaticMarkup(<PrintBill bill={buildTestBill(store, now)} qr={qr} testMode />)).not.toContain('<svg')
  })
  it('phần mã trên giấy đủ 35mm với mã nhỏ nhất', () => {
    const n = QRCode.create('00020101021238560010A0000007270126000697041501121080001234560208QRIBFTTA5303704540115802VN6304F903', { errorCorrectionLevel: 'M' }).modules.size
    expect((QR_PRINT_MM * n) / (n + 2 * VIETQR_QUIET_ZONE)).toBeGreaterThanOrEqual(35)
  })
})

describe('hoá đơn in — công nợ (mig 123)', () => {
  const store = { name: 'Yên Garden', address: null, phone: null }
  const now = new Date('2026-11-09T10:00:00Z')
  it('bill có nợ: dòng "Ghi nợ — Cty Hoà Bình" kèm số tiền', () => {
    const bill = { ...buildTestBill(store, now), payments: [{ instrument: 'cash' as const, amount: 100_000 }, { instrument: 'debt' as const, amount: 200_000 }], debt_customer_name: 'Cty Hoà Bình' }
    const html = renderToStaticMarkup(<PrintBill bill={bill} />)
    for (const t of ['Ghi nợ — Cty Hoà Bình', '200.000', 'GHI NỢ 200.000đ']) expect(html).toContain(t)
    expect(html).not.toContain('ĐÃ THANH TOÁN')
  })
})

describe('hoá đơn vẽ theo mẫu', () => {
  const HET: BlockId[] = ['store_name', 'address', 'phone', 'title', 'printed_at', 'core', 'qr', 'footer']
  const mau = (blocks: object[], core?: object) => parseBillTemplate({ blocks, core })
  const ve = (template: unknown, them: Partial<Parameters<typeof PrintBill>[0]> = {}) => {
    const html = renderToStaticMarkup(<PrintBill bill={buildTestBill(store, now)} qr={qr} autoPrint={false} template={template as BillTemplate} {...them} />)
    return html.slice(html.indexOf('<div class="bill">'))
  }
  const viTri = (html: string, ...chu: string[]) => chu.map((c) => html.indexOf(c))

  it('không truyền mẫu = mẫu gốc', () => {
    expect(ve(undefined)).toBe(ve(DEFAULT_BILL_TEMPLATE))
  })

  it.each([
    ['null', null], ['chuỗi rác', 'x'], ['mảng', [1]], ['{}', {}], ['blocks rác', { blocks: [null, 3, { id: 'logo' }], core: 5 }],
    ['ẩn hết', { blocks: HET.map((id) => ({ id, show: false })) }],
    ['ẩn hết, chưa làm sạch', { version: 1, blocks: [{ id: 'core', show: false }], core: {} }],
    ['cỡ rất lớn, đảo ngược', { blocks: [...HET].reverse().map((id) => ({ id, size: 'xl', bold: true })), core: { table: { size: 'xl' }, itemSize: 'xl', totalSize: 'xl' } }],
  ])('mẫu %s: vẫn đủ món, số món, tổng tiền', (_, template) => {
    const html = ve(template)
    for (const t of [store.name, 'Bàn mẫu', 'Món mẫu 1', '50.000', 'Món mẫu 2', '150.000', 'TỔNG CỘNG', '200.000đ', 'MEVO · Menu Evolution']) expect(html).toContain(t)
    expect(html).toMatch(/Tổng số món<\/span><span class="num">3</)
    const [mon, soMon, tong, mevo] = viTri(html, 'Món mẫu 1', 'Tổng số món', 'TỔNG CỘNG', 'MEVO · Menu')
    expect([mon, soMon, tong, mevo]).toEqual([mon, soMon, tong, mevo].sort((a, b) => a - b))

    // Bill đã thu có giảm giá: mẫu rác cũng không được làm rơi dòng tiền nào.
    const daThu = {
      ...buildTestBill(store, now), grand_discount: 20_000, grand_total: 180_000,
      payments: [{ instrument: 'cash' as const, amount: 130_000 }, { instrument: 'bank' as const, amount: 50_000 }],
      cash_given: 150_000, change_amount: 20_000,
    }
    daThu.sessions[0].discount = 20_000
    const thu = ve(template, { bill: daThu })
    expect(thu).toContain('ĐÃ THANH TOÁN')
    const dongTien: [string, string][] = [
      ['Tổng tiền hàng', '200.000'], ['Giảm giá', '-20.000'], ['Khách cần trả', '180.000đ'],
      ['Tiền mặt', '130.000'], ['Chuyển khoản', '50.000'], ['Khách đưa', '150.000'], ['Tiền thối', '20.000'],
    ]
    for (const [nhan, tien] of dongTien) expect(thu).toContain(`<span class="name">${nhan}</span><span class="num">${tien}</span>`)
  })

  it('ẩn khối nào thì mất đúng dòng đó', () => {
    const html = ve(mau(['address', 'phone', 'title', 'printed_at', 'qr', 'footer'].map((id) => ({ id, show: false }))))
    for (const t of ['236 Bảo Lương', 'diachi', 'ĐT:', 'HOÁ ĐƠN', 'In lúc', '<svg', 'Cảm ơn quý khách']) expect(html).not.toContain(t)
    expect(ve(mau([{ id: 'address', show: false }]))).toContain('ĐT: 0826325523')
  })

  it('thứ tự khối theo mẫu', () => {
    const html = ve(mau([{ id: 'title' }, { id: 'core' }, { id: 'footer' }, { id: 'store_name' }, { id: 'qr' }]))
    const v = viTri(html, 'HOÁ ĐƠN', 'Món mẫu 1', 'Cảm ơn', store.name, '<svg', 'MEVO · Menu')
    expect(v).toEqual([...v].sort((a, b) => a - b))
    expect(v[0]).toBeGreaterThan(0)
  })

  it('vạch ngang đi theo khối; khối đầu tờ không có vạch', () => {
    const soVach = (html: string) => html.split('<hr/>').length - 1
    expect(soVach(ve(null))).toBe(5) // tiêu đề, bàn, tổng tiền, lời cuối, MEVO
    for (const id of ['title', 'core', 'footer'] as const) {
      const html = ve(moveBlock(DEFAULT_BILL_TEMPLATE, id, 0))
      expect(soVach(html)).toBe(4)
      expect(html).not.toMatch(/^<div class="bill">(<div[^>]*>)*<hr\/>/)
    }
    // Địa chỉ, SĐT xếp đầu nhưng quán chưa có: khối kế tiếp mới là khối đầu tờ.
    const bill = buildTestBill({ ...store, address: null, phone: null }, now)
    expect(soVach(ve(mau([{ id: 'address' }, { id: 'title' }, { id: 'store_name' }]), { bill }))).toBe(4)
  })

  it('cỡ, đậm, căn vào đúng khối', () => {
    const html = ve(mau(
      [{ id: 'store_name', size: 'xl', bold: false, align: 'left' }, { id: 'printed_at', align: 'right', size: 'sm' }],
      { table: { size: 'lg', bold: false }, itemSize: 'xl', totalSize: 'xl' },
    ))
    expect(html).toContain(`<div style="text-align:left;font-size:20px;font-weight:400">${store.name}</div>`)
    expect(html).toMatch(/<div style="text-align:right;font-size:11px;font-weight:400">In lúc \d/)
    expect(html).toContain('<div style="font-size:15px;font-weight:400">Bàn mẫu')
    expect(html).toContain('<div style="font-size:14px">Mở lúc')
    expect(html).toContain('font-size:23px') // TỔNG CỘNG = cỡ chính + 3
    expect(html).toContain('font-size:19px') // dòng phụ = cỡ chính − 1
  })

  it('ẩn giờ vào bàn: tên bàn vẫn còn', () => {
    const html = ve(mau([], { table: { showTime: false } }))
    expect(html).toContain('Bàn mẫu')
    expect(html).not.toContain('Mở lúc')
  })

  it('lời cuối in đúng chữ quán gõ, không thành thẻ HTML', () => {
    const html = ve(mau([{ id: 'footer', text: '<b>Cảm ơn</b> & hẹn gặp\nWifi: 123' }]))
    expect(html).toContain('&lt;b&gt;Cảm ơn&lt;/b&gt; &amp; hẹn gặp\nWifi: 123')
    expect(html).not.toContain('<b>')
    expect(html).toContain('white-space:pre-wrap')
  })

  it('in thử: luôn có PHIẾU IN THỬ dù mẫu ẩn tiêu đề; lời quán đặt thì in, ẩn thì ẩn; không có QR', () => {
    const an = ve(mau([{ id: 'title', show: false }, { id: 'footer', show: false }]), { testMode: true })
    expect(an).toContain('PHIẾU IN THỬ')
    expect(an).not.toContain('Không phải hoá đơn')
    expect(an).not.toContain('Cảm ơn')
    expect(an).not.toContain('<svg')
    const rieng = ve(mau([{ id: 'footer', text: 'Hẹn gặp lại' }]), { testMode: true })
    expect(rieng).toContain('Hẹn gặp lại')
    expect(rieng).not.toContain('Không phải hoá đơn')
    expect(ve(null, { testMode: true })).toContain('Không phải hoá đơn — không tạo đơn')
  })

  it('giảm giá sai vẫn chặn in dù có mẫu', () => {
    const bill = { ...buildTestBill(store, now), grand_total: -1 }
    const html = renderToStaticMarkup(<PrintBill bill={bill} template={DEFAULT_BILL_TEMPLATE} />)
    expect(html).toContain(LOI_GIAM_GIA_IN)
    expect(html).not.toContain('TỔNG CỘNG')
  })
})
