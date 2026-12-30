// Mẫu hoá đơn của quán (spec Yên Garden 4.10): thứ tự, cỡ, đậm, căn của từng khối trên tờ 80mm.
// Hàm thuần, dùng được cả ở server lẫn client.
// Hoá đơn là chuyện tiền: mẫu hỏng cỡ nào thì parseBillTemplate cũng trả một mẫu in được, không bao giờ ném.

export type BlockId = 'store_name' | 'address' | 'phone' | 'title' | 'printed_at' | 'core' | 'qr' | 'footer'
export type BillSize = 'sm' | 'md' | 'lg' | 'xl'
/** 'spread': chữ hai đầu dòng, chỉ dùng cho printed_at. */
export type BillAlign = 'left' | 'center' | 'right' | 'spread'
/** text chỉ có ở footer. Khối core và qr chỉ dùng thứ tự / ẩn hiện: cỡ của core nằm ở BillTemplate.core. */
export type BillBlock = { id: BlockId; show: boolean; size: BillSize; bold: boolean; align: BillAlign; text?: string }
export type BillTemplate = {
  version: 1
  blocks: BillBlock[]
  core: { table: { size: BillSize; bold: boolean; showTime: boolean }; itemSize: BillSize; totalSize: BillSize }
}

export const BILL_FOOTER_MAX = 120
export const DEFAULT_BILL_FOOTER = 'Cảm ơn quý khách — hẹn gặp lại!'

/** Đúng tờ hoá đơn đang in trước khi có mẫu. Đổi ở đây là đổi hoá đơn của MỌI quán chưa chỉnh mẫu. */
export const DEFAULT_BILL_TEMPLATE: BillTemplate = {
  version: 1,
  blocks: [
    { id: 'store_name', show: true, size: 'lg', bold: true, align: 'center' },
    { id: 'address', show: true, size: 'md', bold: false, align: 'center' },
    { id: 'phone', show: true, size: 'md', bold: false, align: 'center' },
    { id: 'title', show: true, size: 'md', bold: true, align: 'center' },
    { id: 'printed_at', show: true, size: 'md', bold: false, align: 'spread' },
    { id: 'core', show: true, size: 'md', bold: false, align: 'left' },
    { id: 'qr', show: true, size: 'md', bold: false, align: 'center' },
    { id: 'footer', show: true, size: 'sm', bold: false, align: 'center', text: DEFAULT_BILL_FOOTER },
  ],
  core: { table: { size: 'md', bold: true, showTime: true }, itemSize: 'md', totalSize: 'md' },
}

const SIZES: readonly unknown[] = ['sm', 'md', 'lg', 'xl'] satisfies BillSize[]
const ALIGNS: readonly unknown[] = ['left', 'center', 'right'] satisfies BillAlign[]
/** Tên quán và cụm Bàn – Món – Tổng tiền không ẩn được. */
const ALWAYS_SHOWN: readonly BlockId[] = ['store_name', 'core']

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {})
const size = (v: unknown, goc: BillSize) => (SIZES.includes(v) ? (v as BillSize) : goc)
const bool = (v: unknown, goc: boolean) => (typeof v === 'boolean' ? v : goc)

function footerText(v: unknown): string {
  if (typeof v !== 'string') return DEFAULT_BILL_FOOTER
  // Array.from cắt theo ký tự thật (khớp char_length của Postgres), không cắt đôi biểu tượng cảm xúc.
  const text = Array.from(v.replace(/\r\n?/g, '\n').trim()).slice(0, BILL_FOOTER_MAX).join('').trim()
  return text || DEFAULT_BILL_FOOTER
}

function parseBlock(raw: Record<string, unknown>, goc: BillBlock): BillBlock {
  const align = ALIGNS.includes(raw.align) || (raw.align === 'spread' && goc.id === 'printed_at')
  return {
    id: goc.id,
    show: ALWAYS_SHOWN.includes(goc.id) || bool(raw.show, goc.show),
    size: size(raw.size, goc.size),
    bold: bool(raw.bold, goc.bold),
    align: align ? (raw.align as BillAlign) : goc.align,
    ...(goc.id === 'footer' && { text: footerText(raw.text) }),
  }
}

/** Làm sạch mẫu đọc từ DB / trình duyệt: khối lạ hoặc lặp thì bỏ, thiếu thì bù, giá trị lạ thì về giá trị gốc. */
export function parseBillTemplate(raw: unknown): BillTemplate {
  const { blocks: rawBlocks, core: rawCore } = obj(raw)
  const blocks: BillBlock[] = []
  for (const item of Array.isArray(rawBlocks) ? rawBlocks : []) {
    const b = obj(item)
    const goc = DEFAULT_BILL_TEMPLATE.blocks.find((d) => d.id === b.id)
    if (goc && !blocks.some((x) => x.id === goc.id)) blocks.push(parseBlock(b, goc))
  }
  // Bù khối thiếu ngay sau khối đứng liền trước nó ở mẫu gốc. Duyệt theo thứ tự gốc nên khối liền trước luôn đã có mặt.
  DEFAULT_BILL_TEMPLATE.blocks.forEach((goc, i, all) => {
    if (blocks.some((x) => x.id === goc.id)) return
    const truoc = i === 0 ? -1 : blocks.findIndex((x) => x.id === all[i - 1].id)
    blocks.splice(truoc + 1, 0, parseBlock({}, goc))
  })

  const core = obj(rawCore)
  const table = obj(core.table)
  const goc = DEFAULT_BILL_TEMPLATE.core
  return {
    version: 1,
    blocks,
    core: {
      table: {
        size: size(table.size, goc.table.size),
        bold: bool(table.bold, goc.table.bold),
        showTime: bool(table.showTime, goc.table.showTime),
      },
      itemSize: size(core.itemSize, goc.itemSize),
      totalSize: size(core.totalSize, goc.totalSize),
    },
  }
}

/** Đưa khối tới vị trí toIndex (tính trên danh sách kết quả). Không đổi gì thì trả lại đúng mẫu cũ. */
export function moveBlock(t: BillTemplate, id: BlockId, toIndex: number): BillTemplate {
  const from = t.blocks.findIndex((b) => b.id === id)
  const to = Math.min(Math.max(Math.trunc(toIndex), 0), t.blocks.length - 1)
  if (from < 0 || Number.isNaN(to) || from === to) return t
  const blocks = [...t.blocks]
  blocks.splice(to, 0, ...blocks.splice(from, 1))
  return { ...t, blocks }
}
