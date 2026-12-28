import { describe, expect, it } from 'vitest'

import { layoutByArea, type AreaPlacedTable, type AreaTable, type TableArea } from './area-layout'
import { fitColumns, laneAreas, laneColumns, laneKeepsPlaces, TILE_GAP, TILE_MAX, TILE_MIN, usesLanes, type LaneArea } from './floor-lanes'
import { ALL_AREAS, buildGridGroups, type GridGroup } from './pos-floor-grid'

const placed = (name: string, x: number, y: number): AreaPlacedTable =>
  ({ id: name, table_number: name, area_id: 'a', pos_x: x, pos_y: y, x, y })

const group = (tables: AreaPlacedTable[]): GridGroup => ({ areaId: 'a', name: 'Khu A', color: '#111', tables })

/** Một hàng n bàn ở hàng y, cột 0..n-1. */
const row = (prefix: string, n: number, y: number, from = 0): AreaTable[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${prefix}${from + i + 1}`, table_number: `${prefix}${from + i + 1}`, area_id: prefix, pos_x: i, pos_y: y }))

const groupsOf = (tables: AreaTable[], areas: TableArea[]) => buildGridGroups({
  tables: layoutByArea(tables),
  areas,
  areaFilter: ALL_AREAS,
  status: 'all',
  query: '',
  ctx: { sessionByTable: new Map(), heldByTable: new Map(), bookedByTable: new Map() },
})

const areasWithSpans = (...spans: number[]): LaneArea[] =>
  [{ areaId: 'a', name: 'Khu A', color: null, lanes: spans.map((span, y) => ({ y, span, tables: [] })) }]

describe('usesLanes', () => {
  it('chỉ xếp làn khi xem tất cả và không tìm kiếm', () => {
    expect(usesLanes('all', '')).toBe(true)
    expect(usesLanes('all', '  ')).toBe(true)
    expect(usesLanes('busy', '')).toBe(false)
    expect(usesLanes('all', 'n1')).toBe(false)
  })
})

describe('laneAreas', () => {
  it('bố cục Yên Garden: 4 khu, 6 làn', () => {
    const tables = [
      ...row('V', 3, 0),
      ...row('N', 11, 0),
      ...row('S', 5, 0), ...row('S', 5, 1, 5), ...row('S', 4, 2, 10),
      ...row('T', 8, 0),
    ]
    const areas = [{ id: 'V', name: 'VIP' }, { id: 'N', name: 'Khu N' }, { id: 'S', name: 'Khu S' }, { id: 'T', name: 'Khu T' }]
    const out = laneAreas(groupsOf(tables, areas))

    expect(out.map(a => a.name)).toEqual(['VIP', 'Khu N', 'Khu S', 'Khu T'])
    expect(out.flatMap(a => a.lanes)).toHaveLength(6)
    expect(out.flatMap(a => a.lanes.map(l => l.span))).toEqual([3, 11, 5, 5, 4, 8])
  })

  it('giữ tên, màu, id khu', () => {
    const [area] = laneAreas([group([placed('A1', 0, 0)])])
    expect(area).toMatchObject({ areaId: 'a', name: 'Khu A', color: '#111' })
  })

  it('bàn xếp dọc thành nhiều làn', () => {
    const [vip] = laneAreas([group([placed('V1', 0, 0), placed('V2', 0, 1), placed('V3', 0, 2)])])
    expect(vip.lanes.map(l => l.tables.map(t => t.id))).toEqual([['V1'], ['V2'], ['V3']])
  })

  it('bỏ hàng không có bàn', () => {
    const [area] = laneAreas([group([placed('A2', 0, 3), placed('A1', 0, 0)])])
    expect(area.lanes.map(l => l.y)).toEqual([0, 3])
  })

  it('ô trống giữ chỗ, xếp theo x', () => {
    const [area] = laneAreas([group([placed('A3', 10, 0), placed('A1', 0, 0), placed('A2', 1, 0)])])
    expect(area.lanes[0].span).toBe(11)
    expect(area.lanes[0].tables.map(t => [t.id, t.x])).toEqual([['A1', 0], ['A2', 1], ['A3', 10]])
  })

  it('trùng ô: bàn sau theo tên (kiểu số) dời sang cột trống bên phải, không đẩy bàn khác, không sửa đầu vào', () => {
    const input = [placed('B10', 0, 0), placed('B2', 0, 0), placed('B3', 1, 0), placed('B1', 11, 0), placed('B4', 11, 0)]
    const before = structuredClone(input)
    const [area] = laneAreas([group(input)])

    expect(area.lanes[0].tables.map(t => [t.id, t.x])).toEqual([['B2', 0], ['B3', 1], ['B10', 2], ['B1', 11], ['B4', 12]])
    expect(area.lanes[0].span).toBe(13)
    expect(input).toEqual(before)
  })

  it('bàn bị dời không chiếm chỗ bàn khác', () => {
    const [area] = laneAreas([group([placed('B1', 0, 0), placed('B2', 0, 0), placed('B3', 1, 0)])])
    expect(area.lanes[0].tables.map(t => [t.id, t.x])).toEqual([['B1', 0], ['B3', 1], ['B2', 2]])
  })

  it('thiếu toạ độ, trùng toạ độ, khu đã xoá: mỗi bàn đúng một lần, không chung ô, khu đã xoá ở cuối', () => {
    const t = (id: string, area_id: string | null, pos_x: number | null, pos_y: number | null): AreaTable =>
      ({ id, table_number: id, area_id, pos_x, pos_y })
    const tables = [
      t('A1', 'a', 0, 0), t('A2', 'a', 0, 0), t('A3', 'a', null, null),
      t('L1', null, 0, 0), t('X1', 'da-xoa', 0, 0), t('X2', 'da-xoa', null, null),
    ]
    const out = laneAreas(groupsOf(tables, [{ id: 'a', name: 'Khu A' }]))

    expect(out.map(a => a.name)).toEqual(['Khu A', 'Chưa phân khu'])
    const ids = out.flatMap(a => a.lanes.flatMap(l => l.tables.map(x => x.id)))
    expect([...ids].sort()).toEqual(['A1', 'A2', 'A3', 'L1', 'X1', 'X2'])
    for (const lane of out.flatMap(a => a.lanes)) {
      expect(new Set(lane.tables.map(x => x.x)).size).toBe(lane.tables.length)
      expect(lane.tables.every(x => x.y === lane.y)).toBe(true)
      expect(lane.span).toBe(Math.max(...lane.tables.map(x => x.x)) + 1)
    }
  })
})

describe('laneColumns', () => {
  it('hằng số ô bàn', () => {
    expect([TILE_MIN, TILE_MAX, TILE_GAP]).toEqual([104, 200, 8])
  })

  it('chưa đo thì lấy làn dài nhất', () => {
    expect(laneColumns(areasWithSpans(3, 11, 5), null)).toBe(11)
  })

  it('theo bề rộng nhưng không quá làn dài nhất, ít nhất 1', () => {
    expect(laneColumns(areasWithSpans(11), 1364)).toBe(11)
    expect(laneColumns(areasWithSpans(12), 1364)).toBe(12)
    expect(laneColumns(areasWithSpans(11), 770)).toBe(6)
    expect(laneColumns(areasWithSpans(11), 100)).toBe(1)
  })

  it('fitColumns chỉ cần làn dài nhất, cho cùng kết quả', () => {
    for (const width of [null, 100, 770, 1364, 2400])
      expect(fitColumns(11, width)).toBe(laneColumns(areasWithSpans(3, 11, 5), width))
  })

  it('không có khu nào thì 1', () => {
    expect(laneColumns([], null)).toBe(1)
    expect(laneColumns([], 1364)).toBe(1)
  })
})

describe('laneKeepsPlaces', () => {
  it('giữ chỗ khi làn vừa số cột', () => {
    expect(laneKeepsPlaces({ y: 0, span: 5, tables: [] }, 6)).toBe(true)
    expect(laneKeepsPlaces({ y: 0, span: 6, tables: [] }, 6)).toBe(true)
    expect(laneKeepsPlaces({ y: 0, span: 11, tables: [] }, 6)).toBe(false)
  })
})
