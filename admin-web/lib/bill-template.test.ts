import { describe, expect, it } from 'vitest'
import { DEFAULT_BILL_FOOTER, DEFAULT_BILL_TEMPLATE, moveBlock, parseBillTemplate, type BillTemplate, type BlockId } from './bill-template'

const ids = (t: BillTemplate) => t.blocks.map((b) => b.id)
const block = (t: BillTemplate, id: BlockId) => t.blocks.find((b) => b.id === id)!
const GOC: BlockId[] = ['store_name', 'address', 'phone', 'title', 'printed_at', 'core', 'qr', 'footer']

describe('mẫu gốc', () => {
  it('đúng thứ tự, cỡ, kiểu đang in hôm nay', () => {
    expect(DEFAULT_BILL_TEMPLATE).toEqual({
      version: 1,
      blocks: [
        { id: 'store_name', show: true, size: 'lg', bold: true, align: 'center' },
        { id: 'address', show: true, size: 'md', bold: false, align: 'center' },
        { id: 'phone', show: true, size: 'md', bold: false, align: 'center' },
        { id: 'title', show: true, size: 'md', bold: true, align: 'center' },
        { id: 'printed_at', show: true, size: 'md', bold: false, align: 'spread' },
        { id: 'core', show: true, size: 'md', bold: false, align: 'left' },
        { id: 'qr', show: true, size: 'md', bold: false, align: 'center' },
        { id: 'footer', show: true, size: 'sm', bold: false, align: 'center', text: 'Cảm ơn quý khách — hẹn gặp lại!' },
      ],
      core: { table: { size: 'md', bold: true, showTime: true }, itemSize: 'md', totalSize: 'md' },
    })
  })
})

describe('parseBillTemplate', () => {
  it.each([
    ['null', null], ['undefined', undefined], ['chuỗi', 'rác'], ['số', 7], ['mảng', []], ['mảng có rác', [1, null]], ['{}', {}],
    ['blocks là chuỗi', { blocks: 'x', core: 'y' }], ['blocks là null', { blocks: null, core: null }],
    ['blocks toàn rác', { blocks: [null, 1, 'core', [], {}, { id: 9 }, { id: 'constructor' }] }],
  ])('%s → mẫu gốc', (_, raw) => {
    expect(parseBillTemplate(raw)).toEqual(DEFAULT_BILL_TEMPLATE)
  })

  it('trả bản mới: sửa kết quả không làm hỏng mẫu gốc', () => {
    const t = parseBillTemplate(null)
    t.blocks[0].size = 'xl'
    t.core.table.bold = false
    t.blocks.reverse()
    expect(ids(parseBillTemplate(null))).toEqual(GOC)
    expect(DEFAULT_BILL_TEMPLATE.blocks[0].size).toBe('lg')
    expect(DEFAULT_BILL_TEMPLATE.core.table.bold).toBe(true)
  })

  it('thiếu khối → bù ở đúng chỗ mẫu gốc', () => {
    for (const thieu of GOC) {
      const raw = { ...DEFAULT_BILL_TEMPLATE, blocks: DEFAULT_BILL_TEMPLATE.blocks.filter((b) => b.id !== thieu) }
      expect(parseBillTemplate(raw)).toEqual(DEFAULT_BILL_TEMPLATE)
    }
    expect(ids(parseBillTemplate({ blocks: [{ id: 'footer' }] }))).toEqual(GOC)
  })

  it('quán đã đổi thứ tự rồi thiếu khối → bù ngay sau khối đứng trước nó ở mẫu gốc, giữ thứ tự còn lại', () => {
    const raw = { blocks: [{ id: 'qr' }, { id: 'title' }, { id: 'store_name' }, { id: 'address' }, { id: 'core' }, { id: 'footer' }] }
    expect(ids(parseBillTemplate(raw))).toEqual(['qr', 'title', 'printed_at', 'store_name', 'address', 'phone', 'core', 'footer'])
  })

  it('khối lạ bỏ, khối lặp giữ bản đầu', () => {
    const raw = { blocks: [{ id: 'logo', show: true }, { id: 'store_name', size: 'xl' }, { id: 'store_name', size: 'sm' }] }
    const t = parseBillTemplate(raw)
    expect(ids(t)).toEqual(GOC)
    expect(block(t, 'store_name').size).toBe('xl')
  })

  it('cỡ, căn, đậm, ẩn hiện lạ → giá trị gốc', () => {
    const t = parseBillTemplate({
      blocks: GOC.map((id) => ({ id, show: 'false', size: 'toString', bold: 1, align: 'justify', text: 5 })),
      core: { table: { size: 99, bold: 'x', showTime: 0 }, itemSize: null, totalSize: 'xxl' },
    })
    expect(t).toEqual(DEFAULT_BILL_TEMPLATE)
  })

  it('giá trị hợp lệ được giữ nguyên', () => {
    const t = parseBillTemplate({
      blocks: [{ id: 'address', show: false, size: 'xl', bold: true, align: 'right' }],
      core: { table: { size: 'xl', bold: false, showTime: false }, itemSize: 'lg', totalSize: 'sm' },
    })
    expect(block(t, 'address')).toEqual({ id: 'address', show: false, size: 'xl', bold: true, align: 'right' })
    expect(t.core).toEqual({ table: { size: 'xl', bold: false, showTime: false }, itemSize: 'lg', totalSize: 'sm' })
  })

  it('spread chỉ hợp lệ với giờ in', () => {
    const t = parseBillTemplate({ blocks: GOC.map((id) => ({ id, align: 'spread' })) })
    expect(t).toEqual(DEFAULT_BILL_TEMPLATE)
  })

  it('tên quán và cụm món không ẩn được', () => {
    const t = parseBillTemplate({ blocks: GOC.map((id) => ({ id, show: false })) })
    expect(t.blocks.filter((b) => b.show).map((b) => b.id)).toEqual(['store_name', 'core'])
  })

  it('lời cuối: cắt 120 ký tự, toàn dấu cách → câu gốc, chữ của khối khác bỏ', () => {
    const loi = (text: unknown) => block(parseBillTemplate({ blocks: [{ id: 'footer', text }] }), 'footer').text
    expect(loi('a'.repeat(300))).toBe('a'.repeat(120))
    expect(loi(' \n\t ')).toBe(DEFAULT_BILL_FOOTER)
    expect(loi('')).toBe(DEFAULT_BILL_FOOTER)
    expect(loi('  Hẹn gặp lại <b>&  ')).toBe('Hẹn gặp lại <b>&')
    expect(loi('Dòng 1\r\nDòng 2')).toBe('Dòng 1\nDòng 2')
    // Đếm theo ký tự, không cắt đôi biểu tượng cảm xúc.
    expect(loi('🍺'.repeat(130))).toBe('🍺'.repeat(120))
    expect(block(parseBillTemplate({ blocks: [{ id: 'title', text: 'GIẢ' }] }), 'title')).not.toHaveProperty('text')
  })

  it('đọc lại kết quả của chính nó không đổi gì', () => {
    const t = parseBillTemplate({ blocks: [{ id: 'footer', text: `${'a'.repeat(119)} b` }, { id: 'core' }, { id: 'title', size: 'xl' }] })
    expect(parseBillTemplate(JSON.parse(JSON.stringify(t)))).toEqual(t)
  })
})

describe('moveBlock', () => {
  it('đưa khối tới đúng vị trí, không sửa mẫu cũ', () => {
    const t = moveBlock(DEFAULT_BILL_TEMPLATE, 'qr', 0)
    expect(ids(t)).toEqual(['qr', 'store_name', 'address', 'phone', 'title', 'printed_at', 'core', 'footer'])
    expect(ids(moveBlock(t, 'qr', 6))).toEqual(GOC)
    expect(ids(DEFAULT_BILL_TEMPLATE)).toEqual(GOC)
  })
  it('vị trí ngoài khoảng thì về đầu / cuối', () => {
    expect(ids(moveBlock(DEFAULT_BILL_TEMPLATE, 'core', 99)).at(-1)).toBe('core')
    expect(ids(moveBlock(DEFAULT_BILL_TEMPLATE, 'core', -5))[0]).toBe('core')
  })
  it('đứng yên, khối không có, vị trí không phải số → giữ nguyên mẫu', () => {
    expect(moveBlock(DEFAULT_BILL_TEMPLATE, 'title', 3)).toBe(DEFAULT_BILL_TEMPLATE)
    expect(moveBlock(DEFAULT_BILL_TEMPLATE, 'logo' as BlockId, 0)).toBe(DEFAULT_BILL_TEMPLATE)
    expect(moveBlock(DEFAULT_BILL_TEMPLATE, 'title', NaN)).toBe(DEFAULT_BILL_TEMPLATE)
  })
})
