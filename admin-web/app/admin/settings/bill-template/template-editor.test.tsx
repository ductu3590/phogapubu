import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_BILL_TEMPLATE, moveBlock, type BillBlock, type BillTemplate, type BlockId } from '@/lib/bill-template'

vi.mock('@/lib/actions/bill-template', () => ({ saveBillTemplate: vi.fn() }))
vi.mock('@/lib/actions/print-settings', () => ({ enqueueTestPrint: vi.fn() }))

const { default: TemplateEditor, TemplateEditorView } = await import('./template-editor')

type ViewProps = Parameters<typeof TemplateEditorView>[0]
const store = { name: 'Yên Garden', address: '1 Hoàng Liên', phone: '0912345678' }
const now = '2026-12-29T12:00:00.000Z'
const view = (extra: Partial<ViewProps> = {}) =>
  renderToStaticMarkup(
    <TemplateEditorView
      draft={DEFAULT_BILL_TEMPLATE} dirty={false} canReset={false} busy={null} notice={null} error={null}
      store={store} now={now} printTest={{ mode: 'browser' }}
      onChange={vi.fn()} onSave={vi.fn()} onReset={vi.fn()} onTest={vi.fn()} {...extra}
    />,
  )
const voi = (id: BlockId, sua: Partial<BillBlock>, t: BillTemplate = DEFAULT_BILL_TEMPLATE): BillTemplate =>
  ({ ...t, blocks: t.blocks.map((b) => (b.id === id ? { ...b, ...sua } : b)) })

/** Thẻ mở của nút / ô mang đúng aria-label này; không có thì ''. */
const the = (html: string, nhan: string) => html.match(new RegExp(`<(button|select|textarea|input)[^>]*aria-label="${nhan}"[^>]*>`))?.[0] ?? ''
const nutChu = (html: string, chu: string) => html.match(new RegExp(`<(a|button)[^>]*>(?:(?!</\\1>).)*${chu}(?:(?!</\\1>).)*</\\1>`))?.[0] ?? ''
const xemTruoc = (html: string) => html.slice(html.indexOf('<div class="bill">'))

describe('danh sách dòng', () => {
  it('mỗi dòng có nút lên / xuống đọc được tên', () => {
    const html = view()
    for (const ten of ['Tên quán', 'Địa chỉ', 'Số điện thoại', 'Chữ HOÁ ĐƠN', 'Giờ in', 'Bàn, món, tổng tiền', 'QR chuyển khoản', 'Lời cuối']) {
      expect(the(html, `Đưa ${ten} lên`), ten).not.toBe('')
      expect(the(html, `Đưa ${ten} xuống`), ten).not.toBe('')
    }
  })

  it('nút lên của dòng đầu và nút xuống của dòng cuối khoá, kể cả sau khi đổi thứ tự', () => {
    const html = view()
    expect(the(html, 'Đưa Tên quán lên')).toContain('disabled=""')
    expect(the(html, 'Đưa Tên quán xuống')).not.toContain('disabled=""')
    expect(the(html, 'Đưa Lời cuối xuống')).toContain('disabled=""')
    expect(the(html, 'Đưa Lời cuối lên')).not.toContain('disabled=""')
    const doi = view({ draft: moveBlock(DEFAULT_BILL_TEMPLATE, 'address', 0) })
    expect(the(doi, 'Đưa Địa chỉ lên')).toContain('disabled=""')
    expect(the(doi, 'Đưa Tên quán lên')).not.toContain('disabled=""')
  })

  it('Tên quán và cụm Bàn – món – tổng tiền không có nút ẩn; các dòng khác có', () => {
    const html = view()
    expect(html).not.toContain('Ẩn Tên quán')
    expect(html).not.toContain('Ẩn Bàn, món, tổng tiền')
    for (const ten of ['Địa chỉ', 'Số điện thoại', 'Chữ HOÁ ĐƠN', 'Giờ in', 'QR chuyển khoản', 'Lời cuối']) {
      expect(the(html, `Ẩn ${ten}`), ten).not.toBe('')
    }
    expect(the(view({ draft: voi('address', { show: false }) }), 'Hiện Địa chỉ')).not.toBe('')
  })

  it('QR chỉ đổi thứ tự và ẩn: không bày cỡ / đậm / căn vì không có tác dụng', () => {
    const html = view()
    expect(html).not.toContain('Cỡ chữ QR')
    expect(html).not.toContain('Chữ đậm QR')
    expect(html).not.toMatch(/Căn [a-z ]+ QR/)
  })

  it('cụm món: cỡ và đậm của bàn, hiện giờ, cỡ món, cỡ tổng tiền; không có căn lề', () => {
    const html = view()
    for (const nhan of ['Cỡ chữ Bàn', 'Chữ đậm Bàn', 'Cỡ chữ Món', 'Cỡ chữ Tổng tiền']) expect(the(html, nhan), nhan).not.toBe('')
    expect(html).toContain('Hiện giờ vào và thời gian ngồi')
    expect(html).not.toMatch(/aria-label="Căn [^"]*Bàn/)
  })

  it('Giờ in có thêm kiểu căn hai bên; dòng khác chỉ trái / giữa / phải', () => {
    const html = view()
    expect(the(html, 'Căn hai bên Giờ in')).toContain('aria-pressed="true"')
    expect(html).not.toContain('Căn hai bên Địa chỉ')
    expect(the(html, 'Căn giữa Địa chỉ')).toContain('aria-pressed="true"')
    expect(the(html, 'Căn trái Địa chỉ')).toContain('aria-pressed="false"')
  })

  it('ô lời cuối đếm ký tự như máy chủ đếm', () => {
    expect(view({ draft: voi('footer', { text: 'Cảm ơn' }) })).toContain('6/120')
    expect(view({ draft: voi('footer', { text: '🍺🍺' }) })).toContain('2/120')
  })

  it('quán chưa có địa chỉ: báo ngay ở dòng Địa chỉ, xem trước ghi "Quán chưa nhập"', () => {
    const html = view({ store: { ...store, address: null } })
    expect(html).toContain('Quán chưa nhập nên hoá đơn thật không có dòng này')
    expect(xemTruoc(html)).toContain('Quán chưa nhập')
    expect(view()).not.toContain('Quán chưa nhập')
  })
})

describe('xem trước', () => {
  it('đổi cỡ, chữ và thứ tự là thấy ngay trên tờ xem trước', () => {
    expect(xemTruoc(view())).toContain('font-size:15px;font-weight:700">Yên Garden')
    expect(xemTruoc(view({ draft: voi('store_name', { size: 'xl', bold: false }) }))).toContain('font-size:20px;font-weight:400">Yên Garden')
    expect(xemTruoc(view({ draft: voi('footer', { text: 'Hẹn gặp lại' }) }))).toContain('Hẹn gặp lại')
    const doi = xemTruoc(view({ draft: moveBlock(DEFAULT_BILL_TEMPLATE, 'address', 0) }))
    expect(doi.indexOf('1 Hoàng Liên')).toBeLessThan(doi.indexOf('Yên Garden'))
  })

  it('hiện như bill thật: có QR, chữ HOÁ ĐƠN, không ghi PHIẾU IN THỬ, không có nút In lại', () => {
    const html = view()
    expect(html).toContain('>HOÁ ĐƠN<')
    expect(html).toContain('Mã VietQR')
    expect(html).not.toContain('PHIẾU IN THỬ')
    expect(html).not.toContain('In lại')
  })
})

describe('Lưu, In thử, Về mẫu gốc', () => {
  it('vừa mở trang: Lưu khoá, In thử mở phiếu thử ở tab mới', () => {
    const html = renderToStaticMarkup(<TemplateEditor store={store} now={now} initial={DEFAULT_BILL_TEMPLATE} printTest={{ mode: 'browser' }} />)
    expect(nutChu(html, 'Lưu')).toContain('disabled=""')
    expect(nutChu(html, 'Về mẫu gốc')).toContain('disabled=""')
    expect(nutChu(html, 'In thử')).toMatch(/^<a[^>]*href="\/print\/test-slip"[^>]*target="_blank"/)
  })

  it('có thay đổi chưa lưu: In thử khoá và nói vì sao, Lưu bấm được', () => {
    for (const printTest of [{ mode: 'browser' }, { mode: 'agent', stationId: 'st-pos' }] as const) {
      const html = view({ dirty: true, canReset: true, printTest })
      expect(nutChu(html, 'In thử')).toMatch(/^<button[^>]*disabled=""/)
      expect(nutChu(html, 'In thử')).toContain('aria-describedby="trang-thai-mau"')
      expect(html).toContain('Có thay đổi chưa lưu. Lưu xong mới in thử được.')
      expect(nutChu(html, 'Lưu')).not.toContain('disabled=""')
      expect(html).not.toContain('/print/test-slip')
    }
  })

  it('in qua phần mềm: nút gửi phiếu; trạm Quầy chưa chọn máy in thì khoá và nói vì sao', () => {
    expect(nutChu(view({ printTest: { mode: 'agent', stationId: 'st-pos' } }), 'In thử')).toMatch(/^<button(?![^>]*disabled="")/)
    const chua = view({ printTest: { mode: 'agent', stationId: null } })
    expect(nutChu(chua, 'In thử')).toContain('disabled=""')
    expect(chua).toContain('Trạm Quầy chưa chọn máy in nên chưa in thử được.')
  })

  it('báo đã lưu / báo lỗi đúng câu', () => {
    expect(view({ notice: 'Đã lưu mẫu hoá đơn.' })).toMatch(/role="status"[^>]*>Đã lưu mẫu hoá đơn\.</)
    expect(view({ dirty: true, error: 'Không lưu được' })).toMatch(/role="alert"[^>]*>Không lưu được</)
  })

  it('đang lưu thì khoá các điều khiển', () => {
    expect(view({ dirty: true, busy: 'save' })).toMatch(/<fieldset[^>]*disabled=""/)
  })
})
