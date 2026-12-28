import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { GridGroup } from '@/lib/pos-floor-grid'
import { gridAreaCounts } from '@/lib/pos-floor-grid'
import type { GridTileView } from '@/lib/pos-grid-tile'
import FloorGrid, { FloorGridFilters } from './floor-grid'

const t = (id: string, name: string) => ({ id, table_number: name, x: 0, y: 0, pos_x: 0, pos_y: 0, area_id: 'a1' })
const FREE: GridTileView = { visual: 'free', money: null, seated: null, trayIndex: null, pending: 0, heldAt: null, guest: null, calling: false }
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
} = {}) {
  const views = over.views ?? {}
  return renderToStaticMarkup(
    <FloorGrid
      groups={over.groups ?? groups}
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
