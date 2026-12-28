import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { AreaPlacedTable, FloorLine } from '@/lib/area-layout'
import { arrangeDraft } from '@/lib/floor-canvas'
import FloorArrange, { ArrangeCanvas, type ArrangeTool } from './floor-arrange'
import type { FloorController } from './use-floor-layout'

const at = (id: string, x: number, y: number, area_id: string | null): AreaPlacedTable =>
  ({ id, table_number: id.toUpperCase(), area_id, pos_x: x, pos_y: y, x, y })
const areas = [{ id: 'v', name: 'VIP', color: 'violet' }, { id: 's', name: 'Sân trung tâm', color: 'pink' }]
const tables = [at('v1', 0, 0, 'v'), at('s11', 3, 0, 's'), at('s12', 3, 1, 's'), at('x9', 5, 1, null)]
const lines: FloorLine[] = [{ dir: 'v', at: 3, from: 0, to: 5 }, { dir: 'h', at: 1, from: 0, to: 2 }]

const canvas = (tool: ArrangeTool, over: Partial<Parameters<typeof ArrangeCanvas>[0]> = {}) => renderToStaticMarkup(
  <ArrangeCanvas
    tables={tables} areas={areas} lines={lines} tool={tool} occupied={new Set(['s11'])}
    onMove={vi.fn()} onAddLine={vi.fn()} onRemoveLine={vi.fn()} {...over}
  />,
)
const tile = (html: string, id: string) => html.match(new RegExp(`<button[^>]*data-table-id="${id}"[\\s\\S]*?</button>`))![0]

describe('ArrangeCanvas', () => {
  it('đủ 12 cột, thêm một hàng trống ở cuối, ô trống viền đứt; mọi khu trên một mặt sàn', () => {
    const html = canvas('move', { lines: [] })
    expect(html.match(/data-floor-cell="/g)).toHaveLength(12 * 3)
    expect(html.match(/border-dashed/g)).toHaveLength(12 * 3 - 4)
    expect(html.match(/data-table-id="/g)).toHaveLength(4)
  })
  it('khe và vạch đúng như màn bán hàng: khe có vạch 20px, hàng có tên khu cộng 20px', () => {
    const html = canvas('move')
    expect(html).toContain('grid-template-columns:0px minmax(80px, 200px) 8px minmax(80px, 200px) 8px minmax(80px, 200px) 20px minmax(80px, 200px) 8px')
    expect(html).toContain('grid-template-rows:20px 72px 40px 72px 8px 72px')
  })
  it('vạch dài hơn phần có bàn vẫn hiện đủ để còn xoá được', () => {
    expect(canvas('line').match(/data-floor-cell="/g)).toHaveLength(12 * 6)
    expect(canvas('line', { lines: [{ dir: 'h', at: 9, from: 0, to: 11 }] })).toContain('Xoá vạch ngang giữa hàng 9 và 10')
  })
  it('ô bàn: tên, khu kèm chấm màu, có khách hay trống; không có tiền', () => {
    const html = canvas('move')
    expect(tile(html, 's11')).toContain('S11')
    expect(tile(html, 's11')).toContain('Sân trung tâm')
    expect(tile(html, 's11')).toContain('bg-pink-300')
    expect(tile(html, 's11')).toContain('Có khách')
    expect(tile(html, 'v1')).toContain('Trống')
    expect(tile(html, 'x9')).toContain('Chưa phân khu')
    expect(tile(html, 'v1')).toContain('aria-label="V1, VIP, cột 1, hàng 1, trống. Dùng phím mũi tên để di chuyển."')
    expect(html).not.toContain('đ</')
  })
  it('Kéo bàn: vạch chỉ để nhìn', () => {
    const html = canvas('move')
    expect(html).not.toContain('Xoá vạch')
    expect(html.match(/aria-hidden="true" data-line="/g)).toHaveLength(2)
  })
  it('Kẻ vạch: mỗi vạch là nút có tên đọc được; phím Tab bỏ qua ô bàn', () => {
    const html = canvas('line')
    expect(html).toContain('aria-label="Xoá vạch dọc giữa cột 3 và 4, hàng 1 đến 6"')
    expect(html).toContain('aria-label="Xoá vạch ngang giữa hàng 1 và 2, cột 1 đến 3"')
    expect(html.match(/<button[^>]*data-line="/g)).toHaveLength(2)
    expect(tile(html, 'v1')).toContain('tabindex="-1"')
    expect(tile(canvas('move'), 'v1')).not.toContain('tabindex')
  })
  it('chạm: trình duyệt không tự cuộn mặt sàn ở cả hai chế độ', () => {
    for (const tool of ['move', 'line'] as const) expect(canvas(tool)).toMatch(/data-tool="[a-z]+" class="grid touch-none/)
  })
})

describe('FloorArrange', () => {
  const controller = (over: Partial<FloorController> = {}) => ({
    draft: arrangeDraft({ version: 1, mode: 'areas', lines: [], areas, tables }),
    arrange: true, saving: false, ready: true, areaId: 's', error: null, notice: null, ...over,
  }) as unknown as FloorController
  const render = (floor: FloorController) => renderToStaticMarkup(<FloorArrange floor={floor} occupied={new Set()} />)

  it('mở ra ở Kéo bàn; có Kẻ vạch; giữ tạo khu, đổi tên khu đang chọn, phân bàn vào khu', () => {
    const html = render(controller())
    expect(html).toMatch(/aria-pressed="true"[^>]*>(?:<svg[\s\S]*?<\/svg>)Kéo bàn</)
    expect(html).toMatch(/aria-pressed="false"[^>]*>(?:<svg[\s\S]*?<\/svg>)Kẻ vạch</)
    expect(html).toContain('Tạo khu vực')
    expect(html).toContain('aria-label="Đổi tên khu vực đang chọn"')
    expect(html).toContain('Phân bàn vào khu vực')
    expect(html.match(/data-table-id="/g)).toHaveLength(4)
  })
  it('báo lỗi và báo máy khác đổi sơ đồ ngay trên mặt sàn; quán chưa có bàn thì nói rõ', () => {
    expect(render(controller({ error: 'Vạch kẻ không hợp lệ' }))).toMatch(/role="alert"[^>]*>Vạch kẻ không hợp lệ/)
    expect(render(controller({ notice: 'Sơ đồ đã đổi' }))).toMatch(/role="status"[^>]*>Sơ đồ đã đổi/)
    const empty = { version: 1, mode: 'canvas' as const, lines: [], areas, tables: [] }
    expect(render(controller({ draft: empty }))).toContain('Quán chưa có bàn nào để xếp.')
  })
})
