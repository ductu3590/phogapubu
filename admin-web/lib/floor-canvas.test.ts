import { describe, expect, it } from 'vitest'

import type { AreaTable, FloorLine, FloorSnapshot, TableArea } from './area-layout'
import {
  addLine, areaLabels, arrangeDraft, canvasFromAreas, canvasGroups, canvasHeight, canvasSize, canvasTracks, cellAt, cleanLines, lineFromDrag,
  moveOnCanvas, parseFloorSnapshot, placeOnCanvas, removeLine, sameLine, TILE_HEIGHT, type CanvasGeometry,
} from './floor-canvas'

const t = (id: string, area_id: string | null, pos_x: number | null, pos_y: number | null): AreaTable =>
  ({ id, table_number: id, area_id, pos_x, pos_y })
const at = (tables: { id: string; x: number; y: number }[]) => Object.fromEntries(tables.map(p => [p.id, [p.x, p.y]]))
const v = (col: number, from: number, to: number): FloorLine => ({ dir: 'v', at: col, from, to })
const h = (row: number, from: number, to: number): FloorLine => ({ dir: 'h', at: row, from, to })

/** Sơ đồ anh Tú chọn cho Yên Garden: từ trái qua VIP, Trong nhà, Sân trung tâm, Vườn thông. */
const column = (area: string, x: number, names: string[]) => names.map((name, y) => t(name, area, x, y))
const names = (prefix: string, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}`)
const YG = [
  ...column('V', 0, names('V', 1, 3)),
  ...column('N', 1, names('N', 1, 6)), ...column('N', 2, names('N', 7, 11)),
  ...column('S', 3, names('S', 11, 15)), ...column('S', 4, names('S', 21, 25)), ...column('S', 5, names('S', 31, 34)),
  ...column('T', 6, names('T', 1, 4)), ...column('T', 7, names('T', 5, 8)),
]
const YG_LINES = [v(1, 0, 5), v(3, 0, 5), v(6, 0, 5)]
const YG_AREAS: TableArea[] = [{ id: 'V', name: 'VIP' }, { id: 'N', name: 'Trong nhà' }, { id: 'S', name: 'Sân trung tâm' }, { id: 'T', name: 'Vườn thông' }]

describe('canvasFromAreas', () => {
  const areas = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'rong', name: 'Không có bàn' }]
  it('xếp chồng khu theo thứ tự khu, bỏ hàng trống, Chưa phân khu cuối, vạch ngang suốt giữa hai khu', () => {
    const out = canvasFromAreas(areas, [
      t('L1', null, 2, 0),
      t('B1', 'b', 0, 4), t('B2', 'b', 5, 4),
      t('A1', 'a', 0, 0), t('A2', 'a', 1, 0), t('A3', 'a', 0, 3),
    ])
    expect(at(out.tables)).toEqual({ A1: [0, 0], A2: [1, 0], A3: [0, 1], B1: [0, 2], B2: [5, 2], L1: [2, 3] })
    expect(out.lines).toEqual([h(2, 0, 11), h(3, 0, 11)])
    expect(out.tables.find(p => p.id === 'B1')!.area_id).toBe('b')
  })
  it('bàn chưa có chỗ vẫn nằm trong khu của nó', () => {
    const out = canvasFromAreas(areas, [t('A1', 'a', null, null), t('B1', 'b', null, null)])
    expect(at(out.tables)).toEqual({ A1: [0, 0], B1: [0, 1] })
  })
  it('một khu: không có vạch; quán chưa có bàn: rỗng', () => {
    expect(canvasFromAreas(areas, [t('A1', 'a', 0, 0)]).lines).toEqual([])
    expect(canvasFromAreas(areas, [])).toEqual({ tables: [], lines: [] })
  })
  it('bàn của hai khu đã xoá tranh nhau hàng đầy 12 cột: không mất bàn, không trùng ô, vẫn trong nhóm cuối', () => {
    const tables = [
      ...names('X', 1, 12).map((n, x) => t(n, 'xoa-1', x, 0)),
      ...names('Y', 1, 12).map((n, x) => t(n, 'xoa-2', x, 0)),
      t('A1', 'a', 0, 0),
    ]
    const out = canvasFromAreas(areas, tables)
    expect(out.tables).toHaveLength(25)
    expect(new Set(out.tables.map(p => `${p.x},${p.y}`)).size).toBe(25)
    expect(out.tables.every(p => p.x < 12)).toBe(true)
    expect(out.tables.filter(p => p.id !== 'A1').every(p => p.y >= 1)).toBe(true)
  })
})

describe('placeOnCanvas', () => {
  it('khác khu vẫn chung một lưới: bàn trùng ô, chưa có chỗ, ngoài lưới vào ô trống gần khu của nó', () => {
    const out = placeOnCanvas([t('A1', 'a', 0, 0), t('B1', 'b', 0, 0), t('C1', 'b', null, null), t('D1', 'a', 3, 200), t('E1', 'a', 11, 199)])
    expect(at(out)).toEqual({ A1: [0, 0], B1: [1, 0], C1: [2, 0], D1: [0, 1], E1: [11, 199] })
    expect(out.find(p => p.id === 'B1')!.area_id).toBe('b')
  })
  it('Yên Garden xếp theo cột: bàn mới đứng ngay dưới bàn cuối của cột đó', () => {
    const out = at(placeOnCanvas([...YG, t('S35', 'S', null, null), t('S36', 'S', null, null), t('S16', 'S', null, null), t('N12', 'N', null, null), t('V4', 'V', null, null), t('T9', 'T', null, null)]))
    expect([out.S35, out.S36, out.S16, out.N12, out.V4, out.T9]).toEqual([[5, 4], [5, 5], [3, 5], [2, 5], [0, 3], [7, 4]])
  })
  it('khu mới toanh: hàng mới dưới cùng, không lẫn vào khu khác', () => {
    expect(at(placeOnCanvas([...YG, t('MV1', 'M', null, null), t('MV2', 'M', null, null)]))).toMatchObject({ MV1: [0, 6], MV2: [1, 6] })
  })
})

describe('moveOnCanvas', () => {
  const placed = placeOnCanvas([t('A1', 'a', 0, 0), t('B1', 'b', 1, 0)])
  it('ô trống: chỉ bàn kéo đổi chỗ', () => {
    expect(at(moveOnCanvas(placed, 'A1', 4, 2))).toEqual({ A1: [4, 2], B1: [1, 0] })
  })
  it('ô có bàn khác khu: đổi chỗ, khu của cả hai giữ nguyên', () => {
    const out = moveOnCanvas(placed, 'A1', 1, 0)
    expect(at(out)).toEqual({ A1: [1, 0], B1: [0, 0] })
    expect(Object.fromEntries(out.map(p => [p.id, p.area_id]))).toEqual({ A1: 'a', B1: 'b' })
  })
  it('ngoài 12 cột × 200 hàng: không đổi gì', () => {
    for (const [x, y] of [[12, 0], [-1, 0], [0, 200], [0, -1]]) expect(moveOnCanvas(placed, 'A1', x, y)).toBe(placed)
  })
})

describe('vạch kẻ', () => {
  it('addLine gộp đoạn chồng hoặc nối nhau trong cùng khe, kể cả khi nối hai đoạn có sẵn', () => {
    expect(addLine([v(3, 0, 1)], v(3, 1, 4))).toEqual([v(3, 0, 4)])
    expect(addLine([v(3, 0, 1)], v(3, 2, 4))).toEqual([v(3, 0, 4)])
    expect(addLine([v(3, 0, 1), v(3, 4, 5)], v(3, 2, 3))).toEqual([v(3, 0, 5)])
    expect(addLine([v(3, 0, 5)], v(3, 1, 2))).toEqual([v(3, 0, 5)])
  })
  it('addLine không gộp đoạn cách nhau, khác khe, khác hướng', () => {
    expect(addLine([v(3, 0, 1)], v(3, 3, 4))).toHaveLength(2)
    expect(addLine([v(3, 0, 1)], v(4, 0, 1))).toHaveLength(2)
    expect(addLine([v(3, 0, 1)], h(3, 0, 1))).toHaveLength(2)
  })
  it('removeLine bỏ đúng một vạch', () => {
    expect(removeLine([v(3, 0, 1), h(3, 0, 1)], { ...v(3, 0, 1) })).toEqual([h(3, 0, 1)])
    expect(sameLine(v(1, 0, 1), v(1, 0, 2))).toBe(false)
  })
  it('cleanLines: không phải mảng → rỗng; bỏ phần tử hỏng và trùng hệt, chỉ giữ 4 khoá', () => {
    expect(cleanLines(undefined)).toEqual([])
    expect(cleanLines({ dir: 'v' })).toEqual([])
    expect(cleanLines([
      { ...v(11, 0, 199), mau: 'do' }, h(199, 0, 11), v(11, 0, 199),
      null, 'v', { ...v(1, 0, 1), dir: 'x' }, v(0, 0, 1), v(12, 0, 1), v(1, 2, 1), v(1, -1, 1), v(1, 0, 200), v(1.5, 0, 1),
      h(0, 0, 1), h(200, 0, 1), h(1, 0, 12), { dir: 'h', at: '1', from: 0, to: 1 },
    ])).toEqual([v(11, 0, 199), h(199, 0, 11)])
  })
})

describe('canvasTracks', () => {
  it('khe thường 8px, khe có vạch 20px, hàng có tên khu cộng 20px; hàng đầu chỉ có chỗ của tên khu', () => {
    const tracks = canvasTracks({ cols: 4, rows: 4, lines: [v(2, 0, 0), h(1, 0, 3)], labelRows: [0, 1, 2] })
    expect(tracks.colGaps).toEqual([0, 8, 20, 8])
    expect(tracks.rowGaps).toEqual([20, 40, 28, 8])
    // Vạch ngang nằm giữa phần khe, phía trên tên khu.
    expect(tracks.rowMids).toEqual([0, 10, 4, 4])
  })
  it('vạch ngoài phần có bàn không vẽ, không giãn khe; vạch dài hơn thì cắt tới cột / hàng cuối', () => {
    const tracks = canvasTracks({ cols: 3, rows: 2, lines: [v(3, 0, 1), v(1, 2, 5), v(2, 0, 9), h(1, 0, 11), h(2, 0, 1)], labelRows: [] })
    expect(tracks.lines).toEqual([v(2, 0, 1), h(1, 0, 2)])
    expect(tracks.colGaps).toEqual([0, 8, 20])
    expect(tracks.rowGaps).toEqual([0, 20])
  })
  it('canvasSize: tới cột và hàng cuối có bàn', () => {
    expect(canvasSize(placeOnCanvas([t('A', null, 2, 0), t('B', null, 0, 4)]))).toEqual({ cols: 3, rows: 5 })
    expect(canvasSize([])).toEqual({ cols: 0, rows: 0 })
  })
  it('Yên Garden 8 cột × 6 hàng + 3 vạch dọc + tên khu: không quá 786px', () => {
    const placed = placeOnCanvas(YG)
    const labels = areaLabels(canvasGroups(placed, YG_AREAS))
    const size = canvasSize(placed)
    expect(size).toEqual({ cols: 8, rows: 6 })
    const tracks = canvasTracks({ ...size, lines: YG_LINES, labelRows: labels.map(l => l.y) })
    expect(tracks.colGaps).toEqual([0, 20, 8, 20, 8, 8, 20, 8])
    expect(canvasHeight(tracks, TILE_HEIGHT)).toBe(780)
    expect(canvasHeight(tracks, TILE_HEIGHT)).toBeLessThanOrEqual(786)
  })
})

describe('areaLabels', () => {
  it('phía trên bàn trên cùng bên trái của khu; Chưa phân khu gồm cả bàn của khu đã xoá', () => {
    const placed = placeOnCanvas([t('A1', 'a', 4, 1), t('A2', 'a', 2, 1), t('A3', 'a', 0, 2), t('X', 'xoa', 3, 0), t('L', null, 5, 0)])
    expect(areaLabels(canvasGroups(placed, [{ id: 'a', name: 'A', color: 'pink' }, { id: 'b', name: 'B' }]))).toEqual([
      { areaId: 'a', name: 'A', color: 'pink', x: 2, y: 1 },
      { areaId: null, name: 'Chưa phân khu', color: null, x: 3, y: 0 },
    ])
  })
})

describe('kéo trên mặt sàn', () => {
  // Ô 100×80, khe 10: cột 0 = 0..100, cột 1 = 110..210, …; hàng 0 = 0..80, hàng 1 = 90..170, …
  const spans = (n: number, size: number) => Array.from({ length: n }, (_, i) => ({ start: i * (size + 10), end: i * (size + 10) + size }))
  const geo: CanvasGeometry = { cols: spans(4, 100), rows: spans(4, 80) }

  it('kéo dọc: khe gần điểm bắt đầu nhất, phủ các hàng đã kéo qua; kéo ngược lên cũng vậy', () => {
    expect(lineFromDrag(geo, { x: 216, y: 5 }, { x: 260, y: 255 })).toEqual(v(2, 0, 2))
    expect(lineFromDrag(geo, { x: 216, y: 255 }, { x: 216, y: 5 })).toEqual(v(2, 0, 2))
  })
  it('kéo ngang', () => {
    expect(lineFromDrag(geo, { x: 115, y: 84 }, { x: 430, y: 90 })).toEqual(h(1, 1, 3))
  })
  it('lỡ tay lấn vài px sang ô kế thì không tính ô đó', () => {
    expect(lineFromDrag(geo, { x: 105, y: 2 }, { x: 105, y: 185 })).toEqual(v(1, 0, 1))
  })
  it('kéo quá nửa ô nhưng vắt qua hai ô: lấy ô phủ nhiều hơn', () => {
    expect(lineFromDrag(geo, { x: 105, y: 55 }, { x: 105, y: 125 })).toEqual(v(1, 1, 1))
  })
  it('bắt đầu ở mép ngoài vẫn lấy khe trong lưới, không ra khe 0', () => {
    expect(lineFromDrag(geo, { x: 2, y: 0 }, { x: 2, y: 80 })).toEqual(v(1, 0, 0))
  })
  it('kéo dưới nửa ô, hoặc lưới không có khe: null', () => {
    expect(lineFromDrag(geo, { x: 105, y: 0 }, { x: 105, y: 39 })).toBeNull()
    expect(lineFromDrag(geo, { x: 0, y: 85 }, { x: 49, y: 85 })).toBeNull()
    expect(lineFromDrag({ cols: spans(1, 100), rows: spans(4, 80) }, { x: 50, y: 0 }, { x: 50, y: 200 })).toBeNull()
  })
  it('cellAt: trong khe thì ô gần hơn, ngoài lưới thì null', () => {
    expect(cellAt(geo, { x: 150, y: 100 })).toEqual({ x: 1, y: 1 })
    expect(cellAt(geo, { x: 103, y: 88 })).toEqual({ x: 0, y: 1 })
    expect(cellAt(geo, { x: -1, y: 10 })).toBeNull()
    expect(cellAt(geo, { x: 10, y: 351 })).toBeNull()
  })
})

describe('parseFloorSnapshot + arrangeDraft', () => {
  const areas = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]
  const tables = [t('A1', 'a', 0, 0), t('B1', 'b', 0, 0)]
  it('máy chủ cũ thiếu mode, lines → areas và []', () => {
    expect(parseFloorSnapshot({ version: 4, areas, tables })).toEqual({ version: 4, mode: 'areas', lines: [], areas, tables })
    expect(parseFloorSnapshot({ version: 4, mode: 'canvas', lines: [v(1, 0, 0), null], areas, tables }))
      .toMatchObject({ mode: 'canvas', lines: [v(1, 0, 0)] })
  })
  it('đang areas: nháp xếp chồng khu; đã canvas: giữ đúng chỗ và vạch đã lưu', () => {
    const saved: FloorSnapshot = { version: 4, mode: 'areas', lines: [], areas, tables }
    const first = arrangeDraft(saved)
    expect(first).toMatchObject({ version: 4, mode: 'canvas', areas, lines: [h(1, 0, 11)] })
    expect(at(first.tables)).toEqual({ A1: [0, 0], B1: [0, 1] })

    const again = arrangeDraft({ ...saved, mode: 'canvas', lines: [v(9, 0, 7)], tables: [t('A1', 'a', 3, 2), t('B1', 'b', 0, 0)] })
    expect(at(again.tables)).toEqual({ A1: [3, 2], B1: [0, 0] })
    expect(again.lines).toEqual([v(9, 0, 7)])
  })
})
