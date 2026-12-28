import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { FloorLine } from '@/lib/area-layout'
import type { GridGroup } from '@/lib/pos-floor-grid'
import { gridAreaCounts } from '@/lib/pos-floor-grid'
import type { GridTileView } from '@/lib/pos-grid-tile'
import FloorGrid, { FloorGridFilters } from './floor-grid'

const t = (id: string, name: string) => ({ id, table_number: name, x: 0, y: 0, pos_x: 0, pos_y: 0, area_id: 'a1' })
const FREE: GridTileView = { visual: 'free', money: null, seated: null, trayIndex: null, pending: 0, heldAt: null, guest: null, note: null, calling: false }
const BUSY: GridTileView = { ...FREE, visual: 'serving', money: 485000, seated: '1g12' }

const groups: GridGroup[] = [{ areaId: 'a1', name: 'A', color: 'violet', tables: [t('t1', 'Bàn A1'), t('t2', 'Bàn A2')] }]

function render(over: {
  views?: Record<string, GridTileView>
  groups?: GridGroup[]
  selectedSessionId?: string | null
  pickedSessionIds?: Set<string>
  pickedTableIds?: Set<string>
  sessionOf?: Record<string, string>
  reservationTableIds?: Set<string>
  selectMode?: boolean
  disabled?: Set<string>
  lanes?: boolean
  canvasLines?: FloorLine[] | null
} = {}) {
  const views = over.views ?? {}
  return renderToStaticMarkup(
    <FloorGrid
      groups={over.groups ?? groups}
      lanes={over.lanes ?? false}
      canvasLines={over.canvasLines}
      tile={id => views[id] ?? FREE}
      selectedSessionId={over.selectedSessionId ?? null}
      pickedSessionIds={over.pickedSessionIds ?? new Set()}
      pickedTableIds={over.pickedTableIds ?? new Set()}
      sessionIdOf={id => over.sessionOf?.[id] ?? null}
      reservationMode={over.reservationTableIds !== undefined}
      reservationTableIds={over.reservationTableIds ?? new Set()}
      selectMode={over.selectMode}
      disabledReason={id => (over.disabled?.has(id) ? 'Không ghép được: bàn có khách / đang giữ' : null)}
      onTile={vi.fn()}
    />,
  )
}

describe('FloorGrid', () => {
  it('selectMode (Ghép bàn trống): ô chọn được có aria-pressed true/false, ô khoá không có', () => {
    const html = render({ selectMode: true, pickedTableIds: new Set(['t1']), disabled: new Set(['t2']) })
    const tile = (id: string) => html.match(new RegExp(`<button[^>]*data-table-id="${id}"[^>]*>`))![0]
    expect(tile('t1')).toContain('aria-pressed="true"')
    expect(tile('t2')).not.toContain('aria-pressed')
    expect(render({ pickedTableIds: new Set(['t1']) })).not.toContain('aria-pressed="true"')
    expect(render({ selectMode: true })).toContain('aria-pressed="false"')
  })
  it('bố cục A: lưới liền một khối, không tiêu đề khu, thứ tự giữ theo nhóm', () => {
    const two: GridGroup[] = [
      ...groups,
      { areaId: null, name: 'Chưa phân khu', color: null, tables: [{ ...t('t9', 'Bàn X9'), area_id: null }] },
    ]
    const html = render({ groups: two })
    expect(html).not.toContain('<h3')
    expect(html).not.toContain('A · 2 bàn')
    expect(html.match(/minmax\(156px, 1fr\)/g)).toHaveLength(1)
    expect(html.indexOf('Bàn A1')).toBeLessThan(html.indexOf('Bàn A2'))
    expect(html.indexOf('Bàn A2')).toBeLessThan(html.indexOf('Bàn X9'))
  })
  it('ô có dải tên khu kiểu chấm + chữ, không nền màu (aria-hidden, có title); chưa phân khu xám; không còn chấm 7px', () => {
    const two: GridGroup[] = [
      { areaId: 'a1', name: 'Sân vườn', color: 'violet', tables: [t('t1', 'Bàn A1')] },
      { areaId: null, name: 'Chưa phân khu', color: null, tables: [{ ...t('t9', 'Bàn X9'), area_id: null }] },
    ]
    const html = render({ groups: two })
    const tileOf = (id: string) => html.match(new RegExp(`<button[^>]*data-table-id="${id}"[\\s\\S]*?</button>`))?.[0] ?? ''
    const band = (id: string) => tileOf(id).match(/<span aria-hidden="true" title="[^"]*"[^>]*>[\s\S]*?<\/span><\/span>/)?.[0] ?? ''
    expect(band('t1')).toContain('title="Sân vườn"')
    expect(band('t1')).toContain('text-violet-700')
    expect(band('t1')).toContain('bg-violet-300')
    expect(band('t1')).toContain('>Sân vườn</span>')
    expect(band('t1')).not.toMatch(/bg-violet-(?:50|100)\b|border-b-violet|uppercase/)
    expect(band('t9')).toContain('>Chưa phân khu</span>')
    expect(band('t9')).toContain('bg-slate-300')
    expect(band('t9')).toContain('text-slate-500')
    expect(html).not.toContain('size-[7px]')
  })
  it('ô To 156×120: tên 18px, tiền 17px', () => {
    const html = render({ views: { t1: BUSY } })
    expect(html).toContain('h-[120px]')
    expect(html).not.toContain('h-[76px]')
    expect(html).toContain('text-[18px]')
    expect(html).toContain('text-[17px]')
  })
  it('khách đặt đã đến: ô đang phục vụ có tên, số khách, giờ ngồi, tiền và số mâm', () => {
    const html = render({ views: { t1: { ...BUSY, money: 0, trayIndex: 2, guest: { name: 'Anh Long', count: 6 } } } })
    for (const text of ['Anh Long', '6 khách', '1g12', '0đ', 'Mâm 2', 'Đang phục vụ']) expect(html).toContain(text)
    expect(html).toContain('aria-label="Bàn A1: Đang phục vụ, Anh Long · 6 khách"')
  })
  it('ô có phiên hiện tiền "485.000đ" và "1g12"; ô mâm có "Mâm 2"', () => {
    const html = render({ views: { t1: { ...BUSY, trayIndex: 2 } } })
    expect(html).toContain('485.000đ')
    expect(html).toContain('1g12')
    expect(html).toContain('Mâm 2')
  })
  it('ô đã đặt: đồng hồ + "Đặt 19:30" + tên khách, đọc được bằng aria-label; ô trống hiện "Trống"', () => {
    const html = render({ views: { t1: { ...FREE, visual: 'booked', heldAt: '19:30', guest: { name: 'Anh Nam', count: 6 } } } })
    const tile = html.match(/<button[^>]*data-table-id="t1"[\s\S]*?<\/button>/)![0]
    expect(tile).toContain('Đặt 19:30')
    expect(tile).toContain('>Anh Nam</span>')
    expect(tile).toContain('lucide-clock')
    expect(tile).toContain('aria-label="Bàn A1: Đặt 19:30, Anh Nam · 6 khách"')
    expect(html.match(/lucide-clock/g)).toHaveLength(1)
    expect(html).toContain('Trống')
  })
  it('ô chờ duyệt có nhãn "Chờ duyệt · 2"; ô gọi NV có "Gọi NV"', () => {
    const html = render({ views: { t1: { ...BUSY, visual: 'pending', pending: 2 }, t2: { ...BUSY, calling: true } } })
    expect(html).toContain('Chờ duyệt · 2')
    expect(html).toContain('Gọi NV')
  })
  it('nhãn "Gọi NV" đứng một mình màu đỏ (critical), không phải amber', () => {
    const html = render({ views: { t1: { ...BUSY, calling: true } } })
    const badge = html.match(/<span class="[^"]*">(?:<svg[\s\S]*?<\/svg>)Gọi NV<\/span>/)?.[0] ?? ''
    expect(badge).toContain('bg-red-600')
    expect(badge).not.toContain('amber')
  })
  it('ô vừa chờ duyệt vừa gọi NV: đủ "Chờ duyệt · 2", Gọi NV chỉ còn icon đỏ có aria-label', () => {
    const html = render({ views: { t1: { ...BUSY, visual: 'pending', pending: 2, calling: true } } })
    expect(html).toContain('Chờ duyệt · 2')
    expect(html).not.toContain('Gọi NV')
    const icon = html.match(/<span[^>]*aria-label="Đang gọi nhân viên"[^>]*>/)?.[0] ?? ''
    expect(icon).toContain('title="Đang gọi nhân viên"')
    expect(icon).toContain('bg-red-600')
  })
  // Ưu tiên viền (spec §5.3): chọn bàn cho đặt bàn > bill đang mở (đậm) > đang tick (cam) > chờ duyệt (vàng).
  // Chờ duyệt vẫn nổi nhờ chấm nháy + nhãn "Chờ duyệt · N"; ở chế độ gộp thu ngân phải thấy ô nào đã tick.
  describe('viền chọn', () => {
    const tileOf = (html: string, id: string) => html.match(new RegExp(`<button[^>]*data-table-id="${id}"[^>]*>`))?.[0] ?? ''
    const PENDING: GridTileView = { ...BUSY, visual: 'pending', pending: 1 }
    it('chờ duyệt mà đang mở bill → viền đậm, không vàng', () => {
      const html = render({ views: { t1: PENDING }, sessionOf: { t1: 's1' }, selectedSessionId: 's1' })
      expect(tileOf(html, 't1')).toContain('ring-foreground')
      expect(tileOf(html, 't1')).not.toContain('ring-amber-500')
    })
    it('chờ duyệt mà đang tick gộp → viền cam, không vàng', () => {
      const html = render({ views: { t1: PENDING }, sessionOf: { t1: 's1' }, pickedSessionIds: new Set(['s1']) })
      expect(tileOf(html, 't1')).toContain('ring-primary')
      expect(tileOf(html, 't1')).not.toContain('ring-amber-500')
    })
    it('chờ duyệt không chọn gì → viền vàng', () => {
      const html = render({ views: { t1: PENDING }, sessionOf: { t1: 's1' } })
      expect(tileOf(html, 't1')).toContain('ring-amber-500')
    })
    it('bill đang mở thắng tick', () => {
      const html = render({ views: { t1: BUSY }, sessionOf: { t1: 's1' }, selectedSessionId: 's1', pickedTableIds: new Set(['t1']) })
      expect(tileOf(html, 't1')).toContain('ring-foreground')
      expect(tileOf(html, 't1')).not.toContain('ring-primary')
    })
    it('chọn bàn cho đặt bàn thắng tất cả', () => {
      const html = render({ views: { t1: PENDING }, sessionOf: { t1: 's1' }, selectedSessionId: 's1', reservationTableIds: new Set(['t1']) })
      expect(tileOf(html, 't1')).toContain('ring-info-dot')
      expect(tileOf(html, 't1')).not.toContain('ring-foreground')
    })
  })
  it('groups rỗng → "Không có bàn nào khớp bộ lọc."', () => {
    expect(render({ groups: [] })).toContain('Không có bàn nào khớp bộ lọc.')
  })
  it('grid dùng repeat(auto-fill, minmax(156px, 1fr)), khe 10px', () => {
    expect(render()).toContain('repeat(auto-fill, minmax(156px, 1fr))')
    expect(render()).toContain('gap:10px')
  })
})

describe('FloorGrid trên mặt sàn chung', () => {
  const at = (id: string, x: number, y: number, area_id: string | null) => ({ ...t(id, id.toUpperCase()), x, y, area_id })
  // Hai khu cạnh nhau theo chiều ngang: VIP cột 0, Sân cột 2–3 (cột 1 để trống).
  const floor: GridGroup[] = [
    { areaId: 'v', name: 'VIP', color: 'violet', tables: [at('v1', 0, 0, 'v'), at('v2', 0, 1, 'v')] },
    { areaId: 's', name: 'Sân', color: 'pink', tables: [at('s11', 2, 0, 's'), at('s12', 2, 1, 's'), at('s21', 3, 1, 's')] },
  ]
  const lines: FloorLine[] = [{ dir: 'v', at: 2, from: 0, to: 5 }, { dir: 'h', at: 1, from: 0, to: 0 }, { dir: 'v', at: 9, from: 0, to: 5 }]
  const canvas = (over: Parameters<typeof render>[0] = {}) => render({ groups: floor, canvasLines: lines, ...over })
  const styleOf = (html: string, id: string) => html.match(new RegExp(`style="([^"]*)"[^>]*><button[^>]*data-table-id="${id}"`))![1]

  it('bàn đứng đúng cột, đúng hàng; chỉ vẽ tới cột và hàng cuối có bàn; khe có vạch 20px, hàng có tên khu thêm 20px', () => {
    const html = canvas()
    expect(html).toContain('data-floor-canvas="sales"')
    expect(html).not.toContain('data-lane=')
    expect(html).toContain('grid-template-columns:0px minmax(104px, 200px) 8px minmax(104px, 200px) 20px minmax(104px, 200px) 8px minmax(104px, 200px)')
    expect(html).toContain('grid-template-rows:20px 120px 20px 120px')
    expect(styleOf(html, 'v1')).toBe('grid-column:2;grid-row:2')
    expect(styleOf(html, 's21')).toBe('grid-column:8;grid-row:4')
  })
  it('vạch chỉ để nhìn (aria-hidden), cắt theo phần có bàn; vạch ngoài phần có bàn không vẽ', () => {
    const html = canvas()
    expect([...html.matchAll(/data-line="([^"]*)"/g)].map(m => m[1])).toEqual(['v:2:0-1', 'h:1:0-0'])
    expect(html.match(/aria-hidden="true" data-line="/g)).toHaveLength(2)
    expect(html).not.toContain('Xoá vạch')
    expect(html).toContain('bg-slate-400')
  })
  it('tên khu ghi trên bàn trên cùng bên trái, dừng trước vạch dọc / khu kế bên; dải ô là tên khách', () => {
    const html = canvas()
    const label = (id: string) => html.match(new RegExp(`data-area-label="${id}" title="([^"]*)" style="([^"]*)"`))!
    expect(label('v').slice(1)).toEqual(['VIP', 'grid-row:1;grid-column:2 / 5;height:20px'])
    expect(label('s').slice(1)).toEqual(['Sân', 'grid-row:1;grid-column:6 / 9;height:20px'])
    expect(html.match(/data-band="guest"/g)).toHaveLength(5)
  })
  it('chọn bàn cho đặt bàn, ghép bàn và bill đang mở như màn theo làn', () => {
    const html = canvas({
      views: { v1: BUSY }, sessionOf: { v1: 'phien' }, selectedSessionId: 'phien',
      reservationTableIds: new Set(['s11']), selectMode: true, pickedTableIds: new Set(['s12']), disabled: new Set(['s21']),
    })
    const open = (id: string) => html.match(new RegExp(`<button[^>]*data-table-id="${id}"[^>]*>`))![0]
    expect(open('v1')).toContain('ring-foreground')
    expect(open('s11')).toContain('ring-info-dot')
    expect(open('s12')).toContain('aria-pressed="true"')
    expect(open('s21')).toContain('disabled=""')
  })
  it('thứ tự phím Tab theo hàng rồi cột, không theo khu', () => {
    expect([...canvas().matchAll(/data-table-id="([^"]*)"/g)].map(m => m[1])).toEqual(['v1', 's11', 'v2', 's12', 's21'])
  })
})

describe('FloorGrid theo làn', () => {
  const at = (id: string, name: string, x: number, y: number, area_id: string | null) => ({ ...t(id, name), x, y, area_id })
  const yard: GridGroup[] = [
    { areaId: 'v', name: 'VIP', color: 'violet', tables: [at('v1', 'V1', 0, 0, 'v')] },
    { areaId: 's', name: 'Sân vườn', color: 'pink', tables: [at('s1', 'S1', 0, 0, 's'), at('s11', 'S11', 10, 0, 's'), at('s2', 'S2', 0, 2, 's')] },
    { areaId: null, name: 'Chưa phân khu', color: null, tables: [at('x9', 'X9', 0, 0, null)] },
  ]
  const lanes = (over: Parameters<typeof render>[0] = {}) => render({ groups: yard, lanes: true, ...over })
  const tileOf = (html: string, id: string) => html.match(new RegExp(`<button[^>]*data-table-id="${id}"[\\s\\S]*?</button>`))![0]
  const openTag = (html: string, id: string) => tileOf(html, id).match(/^<button[^>]*>/)![0]
  const bandOf = (html: string, id: string) => tileOf(html, id).match(/<span[^>]*data-band[^>]*>([\s\S]*?)<\/span><span class="min-w-0">/)![1]
  const visibleText = (html: string) => html.replace(/<[^>]*>/g, '|')
  const GUEST: GridTileView = { ...BUSY, guest: { name: 'Anh Long', count: 6 } }

  it('mỗi khu một section theo thứ tự khu, mỗi hàng có bàn một làn', () => {
    const html = lanes()
    const sections = [...html.matchAll(/<section[^>]*>/g)].map(m => m[0])
    expect(sections.map(s => s.match(/aria-label="([^"]*)"/)![1])).toEqual(['VIP', 'Sân vườn', 'Chưa phân khu'])
    expect(sections.map(s => s.match(/data-area-id="([^"]*)"/)![1])).toEqual(['v', 's', ''])
    expect(html.match(/data-lane="/g)).toHaveLength(4)
    expect(html.match(/data-table-id="/g)).toHaveLength(5)
    expect(html).not.toContain('auto-fill')
  })
  it('chưa đo bề ngang: mọi làn cùng số cột của làn dài nhất, bàn đứng đúng cột x + 1', () => {
    const html = lanes()
    expect(html.match(/repeat\(11, minmax\(0, 200px\)\)/g)).toHaveLength(4)
    expect(html).toMatch(/grid-column-start:11"[^>]*><button[^>]*data-table-id="s11"/)
    expect(html).toMatch(/grid-column-start:1"[^>]*><button[^>]*data-table-id="s2"/)
  })
  it('vạch: 1px giữa hai làn cùng khu, 2px giữa hai khu; cộng khoảng cách 11px và 13px', () => {
    const html = lanes()
    expect(html.match(/data-separator="lane" class="mt-\[5px\] mb-\[5px\] h-px /g)).toHaveLength(1)
    expect(html.match(/data-separator="area" class="mt-\[5px\] mb-\[6px\] h-\[2px\] /g)).toHaveLength(2)
  })
  it('nhãn khu: màu khu, title tên đủ, aria-hidden, không nền màu; tên khu không lặp trên ô', () => {
    const html = lanes()
    const label = html.match(/<div aria-hidden="true" title="Sân vườn"[\s\S]*?<\/div><\/div>/)![0]
    expect(label).toContain('text-pink-700')
    expect(label).toContain('bg-pink-300')
    expect(label).toContain('truncate')
    expect(label).not.toMatch(/bg-pink-(?:50|100)\b/)
    expect(html).toMatch(/<div aria-hidden="true" title="Chưa phân khu"[^>]*>[\s\S]*?text-slate-500/)
    expect(tileOf(html, 's1')).not.toContain('Sân vườn')
  })
  it('có khách: dải đỉnh ô có tên + số khách, tên chỉ thấy một lần; tiền và giờ ngồi như bàn không tên', () => {
    const html = lanes({ views: { s1: GUEST } })
    const band = visibleText(bandOf(html, 's1'))
    expect(band).toContain('Anh Long')
    expect(band).toContain('· 6 khách')
    expect(band).toContain('(6K)')
    expect(visibleText(tileOf(html, 's1')).match(/Anh Long/g)).toHaveLength(1)
    expect(visibleText(tileOf(html, 's1'))).toContain('485.000đ')
    expect(visibleText(tileOf(html, 's1'))).toContain('1g12')
    expect(openTag(html, 's1')).toContain('aria-label="S1: Đang phục vụ, Anh Long · 6 khách"')
  })
  it('khách không có số người: dải chỉ có tên', () => {
    expect(visibleText(bandOf(lanes({ views: { s1: { ...BUSY, guest: { name: 'Anh Long', count: null } } } }), 's1')).replaceAll('|', '')).toBe('Anh Long')
  })
  it('bàn đã đặt chưa đến: tên khách ở dải, nhãn "Đặt 19:30" vẫn ở dưới', () => {
    const html = lanes({ views: { s1: { ...FREE, visual: 'booked', heldAt: '19:30', guest: { name: 'Anh Nam', count: 6 } } } })
    expect(bandOf(html, 's1')).toContain('Anh Nam')
    expect(visibleText(tileOf(html, 's1'))).toContain('Đặt 19:30')
    expect(visibleText(tileOf(html, 's1')).match(/Anh Nam/g)).toHaveLength(1)
  })
  it('bàn trống: dải trống, không chữ, không biểu tượng', () => {
    const html = lanes()
    expect(bandOf(html, 's1')).toBe('')
    expect(openTag(html, 's1')).toContain('aria-label="S1: Trống"')
  })
  it('ô hẹp: có cách viết ngắn cho nhãn, tiền 15px; tiền và số lượt chờ duyệt không nằm trong phần cắt đuôi', () => {
    const html = lanes({ views: { s1: { ...BUSY, calling: true }, s2: { ...BUSY, visual: 'pending', pending: 12 } } })
    const busy = tileOf(html, 's1')
    expect(busy).toContain('@container')
    const quiet = tileOf(lanes({ views: { s1: BUSY } }), 's1')
    expect(quiet).toMatch(/class="hidden @max-\[122px\]:inline">Phục vụ</)
    expect(quiet).toMatch(/class="@max-\[122px\]:hidden">Đang phục vụ</)
    const money = busy.match(/<span class="([^"]*)">485\.000đ</)![1]
    expect(money).toContain('@max-[122px]:text-[15px]')
    expect(money.split(' ')).toContain('leading-5')
    expect(money).not.toContain('truncate')
    expect(lanes({ views: { s1: { ...BUSY, money: 12_500_000 } } })).toMatch(/@max-\[122px\]:text-\[13px\][^>]*>12\.500\.000đ</)
    const count = tileOf(html, 's2').match(/<span class="([^"]*)"> · 12</)![1]
    expect(count).toContain('shrink-0')
    expect(count).not.toContain('truncate')
  })
  it('dòng tiền cao đúng 20px ở lưới xếp liền', () => {
    expect(render({ views: { t1: BUSY } }).match(/<span class="([^"]*)">485\.000đ</)![1].split(' ')).toContain('leading-5')
  })
  it('ô hẹp: chữ trạng thái viết ngắn, aria-label giữ chữ đủ', () => {
    const html = lanes({
      views: {
        v1: { ...FREE, visual: 'booked', heldAt: '22:00' },
        s1: { ...BUSY, visual: 'pending', pending: 2 },
        s2: { ...BUSY, visual: 'late' },
        s11: { ...BUSY, visual: 'late', pending: 3 },
      },
    })
    const narrow = (id: string) => tileOf(html, id).match(/class="hidden @max-\[122px\]:inline">([^<]*)</)![1]
    const wide = (id: string) => tileOf(html, id).match(/class="@max-\[122px\]:hidden">([^<]*)</)![1]
    expect(['v1', 's1', 's2', 's11'].map(narrow)).toEqual(['22:00', 'Duyệt', 'Trễ', 'Trễ'])
    expect(['v1', 's1', 's2', 's11'].map(wide)).toEqual(['Đặt 22:00', 'Chờ duyệt', 'Trễ / xung đột', 'Trễ / xung đột'])
    expect(openTag(html, 'v1')).toContain('aria-label="V1: Đặt 22:00"')
    expect(openTag(html, 's1')).toContain('aria-label="S1: Chờ duyệt · 2"')
    expect(openTag(html, 's2')).toContain('aria-label="S2: Trễ / xung đột"')
  })
  it('cạnh nhãn "Gọi NV": chữ trạng thái viết ngắn ở mọi bề ngang, aria-label đủ chữ; lưới xếp liền giữ chữ đủ', () => {
    const views = { s1: { ...BUSY, calling: true }, s2: { ...BUSY, visual: 'late' as const, calling: true } }
    const html = lanes({ views })
    expect(visibleText(tileOf(html, 's1'))).toContain('|Phục vụ|')
    expect(visibleText(tileOf(html, 's1'))).not.toContain('Đang phục vụ')
    expect(visibleText(tileOf(html, 's2'))).toContain('|Trễ|')
    expect(visibleText(tileOf(html, 's2'))).not.toContain('Trễ / xung đột')
    expect(tileOf(html, 's1')).toMatch(/class="@max-\[144px\]:hidden">Gọi NV</)
    expect(openTag(html, 's1')).toContain('aria-label="S1: Đang phục vụ, đang gọi nhân viên"')
    const flat = tileOf(lanes({ views, lanes: false }), 's1')
    expect(visibleText(flat)).toContain('|Đang phục vụ|')
    expect(flat).toContain('</svg>Gọi NV</span>')
  })
  it('đồng hồ giờ đặt không bị ẩn ở ô hẹp', () => {
    const clock = lanes({ views: { v1: { ...FREE, visual: 'booked', heldAt: '22:00' } } }).match(/<svg[^>]*lucide-clock[^>]*>/)![0]
    expect(clock).not.toContain('hidden"')
    expect(clock).not.toContain('@max-')
  })
  it('ô hẹp vừa chờ duyệt vừa gọi NV: ẩn chấm nháy nhường chỗ tên bàn; chỉ chờ duyệt thì còn chấm', () => {
    const html = lanes({ views: { s1: { ...BUSY, visual: 'pending', pending: 12, calling: true }, s2: { ...BUSY, visual: 'pending', pending: 2 } } })
    const dot = (id: string) => tileOf(html, id).match(/<span class="([^"]*)" aria-hidden="true"><span class="[^"]*animate-ping/)![1]
    expect(dot('s1')).toContain('@max-[122px]:hidden')
    expect(dot('s2')).not.toContain('@max-[122px]:hidden')
    // Tên bàn cần từng pixel: chuông 16px, không khoảng cách.
    expect(tileOf(html, 's1').match(/<span role="img"[^>]*>/)![0]).toContain('@max-[122px]:size-4')
    expect(tileOf(html, 's1')).toContain('@max-[122px]:gap-0 @max-[122px]:pr-0')
  })
  it('số mâm không bị cắt đuôi', () => {
    const tray = lanes({ views: { s1: { ...BUSY, trayIndex: 12 } } }).match(/<span class="([^"]*)">Mâm 12</)![1]
    expect(tray).toContain('shrink-0')
    expect(tray).not.toContain('truncate')
  })
  it.each([true, false])('lanes=%s: ghi chú có biểu tượng, nằm trong title và cuối aria-label; không ghi chú thì giữ nguyên', (on) => {
    const html = lanes({ lanes: on, views: { s1: { ...GUEST, note: 'Sinh nhật' }, s2: GUEST } })
    expect(html.match(/lucide-sticky-note/g)).toHaveLength(1)
    expect(tileOf(html, 's1')).toMatch(/<span title="Sinh nhật"[^>]*><svg[^>]*lucide-sticky-note/)
    expect(openTag(html, 's1')).toMatch(/title="[^"]*Sinh nhật"/)
    expect(openTag(html, 's1')).toContain('aria-label="S1: Đang phục vụ, Anh Long · 6 khách, ghi chú: Sinh nhật"')
    expect(openTag(html, 's2')).toContain('aria-label="S2: Đang phục vụ, Anh Long · 6 khách"')
    expect(openTag(html, 's2')).not.toContain('hi chú')
    expect(openTag(html, 'x9')).toContain('aria-label="X9: Trống"')
  })
  it('khoá ô, ô đang chọn, aria-pressed giống nhau ở hai kiểu', () => {
    const over = {
      views: { s1: BUSY }, sessionOf: { s1: 'k1' }, selectedSessionId: 'k1',
      selectMode: true, pickedTableIds: new Set(['v1']), disabled: new Set(['s2']),
    }
    const [a, b] = [lanes(over), lanes({ ...over, lanes: false })]
    for (const id of ['v1', 's1', 's11', 's2', 'x9']) expect(openTag(a, id)).toBe(openTag(b, id))
    expect(openTag(a, 'v1')).toContain('aria-pressed="true"')
    expect(openTag(a, 's1')).toContain('ring-foreground')
    expect(openTag(a, 's2')).toContain('disabled=""')
    expect(openTag(a, 's2')).toContain('Không ghép được')
  })
  it('groups rỗng → câu báo không khớp, không vẽ làn', () => {
    const html = lanes({ groups: [] })
    expect(html).toContain('Không có bàn nào khớp bộ lọc.')
    expect(html).not.toContain('<section')
  })
})

describe('FloorGridFilters', () => {
  it('hiện "Sắp có khách đặt" kèm số đếm; chọn khu là ô thả xuống "Tên (N)"', () => {
    const html = renderToStaticMarkup(
      <FloorGridFilters
        areaItems={gridAreaCounts([t('t1', 'Bàn A1'), t('t2', 'Bàn A2')], [{ id: 'a1', name: 'Khu A' }])}
        areaFilter="__all__"
        onArea={vi.fn()}
        counts={{ all: 2, busy: 1, free: 1, pending: 0, booked: 3 }}
        status="all"
        onStatus={vi.fn()}
        query=""
        onQuery={vi.fn()}
      />,
    )
    expect(html).toContain('Sắp có khách đặt')
    expect(html).toContain('>3<')
    expect(html).toContain('<select')
    expect(html).toContain('aria-label="Lọc theo khu"')
    expect(html).toContain('>Tất cả khu (2)</option>')
    expect(html).toContain('>Khu A (2)</option>')
    expect(html).not.toContain('role="group" aria-label="Lọc theo khu"')
  })
})
