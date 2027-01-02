// Mặt sàn chung của tab "Sơ đồ" (Yên Garden 2026-12-28): mọi bàn chung một lưới 12 cột × 200 hàng, người dùng tự kẻ
// vạch vào khe giữa các ô để tạo khoảng trống. Logic thuần, dùng CHUNG cho màn bán hàng và màn Xếp bàn để hai màn
// khớp nhau từng cột, từng khe.

import {
  layoutByArea, type AreaPlacedTable, type AreaTable, type FloorDraft, type FloorLine, type FloorSnapshot, type TableArea,
} from '@/lib/area-layout'
import { laneAreas, TILE_GAP } from '@/lib/floor-lanes'
import { ALL_AREAS, buildGridGroups, type GridGroup } from '@/lib/pos-floor-grid'
import { LAYOUT_COLS, layoutTables, moveTable } from '@/lib/table-layout'

export const CANVAS_ROWS = 200
/** Khớp giới hạn của pos_save_floor_canvas. */
export const LINES_MAX = 300
/** Chiều cao ô bàn ở màn bán hàng (GridTile h-[120px]). */
export const TILE_HEIGHT = 120
/** Khe có vạch kẻ. Khe thường là TILE_GAP. */
export const LINE_GAP = 20
/** Dòng tên khu nằm trong khe, ngay trên ô bàn. */
export const LABEL_HEIGHT = 20

/** Lưu mà không nhận được trả lời: có thể đã ghi rồi. Bấm lưu lại vẫn an toàn vì máy chủ so phiên bản sơ đồ. */
export const FLOOR_SAVE_UNSURE = 'Chưa xác nhận được sơ đồ đã lưu hay chưa. Kiểm tra mạng rồi bấm Lưu sơ đồ lại. Nếu báo máy khác đã thay đổi sơ đồ thì bấm Hủy chỉnh sửa để xem bản mới.'
export const FLOOR_READ_NETWORK_ERROR = 'Không tải được sơ đồ. Kiểm tra mạng rồi thử lại.'

// ─── Đọc từ máy chủ ─────────────────────────────────────────────────────────

const int = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

/** Vạch từ máy chủ: bỏ phần tử hỏng hoặc trùng hệt, chỉ giữ 4 khoá của giao kèo. */
export function cleanLines(value: unknown): FloorLine[] {
  if (!Array.isArray(value)) return []
  const out: FloorLine[] = []
  for (const item of value as unknown[]) {
    if (typeof item !== 'object' || item === null) continue
    const { dir, at, from, to } = item as Record<string, unknown>
    if (dir !== 'v' && dir !== 'h') continue
    const [atMax, endMax] = dir === 'v' ? [LAYOUT_COLS - 1, CANVAS_ROWS - 1] : [CANVAS_ROWS - 1, LAYOUT_COLS - 1]
    if (!int(at, 1, atMax) || !int(from, 0, endMax) || !int(to, from, endMax)) continue
    const line: FloorLine = { dir, at, from, to }
    if (!out.some(l => sameLine(l, line))) out.push(line)
  }
  return out
}

/** Máy chủ chưa có hai khoá mới (trước mig 164) thì coi như mỗi khu một lưới, chưa có vạch. */
export function parseFloorSnapshot(data: unknown): FloorSnapshot {
  const raw = data as Omit<FloorSnapshot, 'mode' | 'lines'> & { mode?: unknown; lines?: unknown }
  return { ...raw, mode: raw.mode === 'canvas' ? 'canvas' : 'areas', lines: cleanLines(raw.lines) }
}

// ─── Chỗ của bàn ────────────────────────────────────────────────────────────

/** Mọi bàn chung một lưới. Bàn trùng ô, chưa có chỗ hoặc ngoài lưới nối tiếp dãy trong khu của nó; không bao giờ mất bàn. */
export function placeOnCanvas(tables: AreaTable[]): AreaPlacedTable[] {
  return layoutTables(tables.map(t => (t.pos_y !== null && t.pos_y >= CANVAS_ROWS ? { ...t, pos_x: null, pos_y: null } : t)), { rows: CANVAS_ROWS, newAreaBelow: true })
}

/** Kéo bàn sang ô (x, y); ô đã có bàn (kể cả khác khu) thì đổi chỗ. Khu của bàn không đổi. */
export function moveOnCanvas(tables: AreaPlacedTable[], id: string, x: number, y: number): AreaPlacedTable[] {
  return y >= CANVAS_ROWS ? tables : moveTable(tables, id, x, y)
}

/** Mọi bàn, nhóm theo khu đúng thứ tự màn bán hàng: khu không có bàn bị bỏ, "Chưa phân khu" cuối. */
export const canvasGroups = (tables: AreaPlacedTable[], areas: TableArea[]) => buildGridGroups({
  tables, areas, areaFilter: ALL_AREAS, status: 'all', query: '',
  ctx: { sessionByTable: new Map(), heldByTable: new Map(), bookedByTable: new Map() },
})

/**
 * Bản nháp đầu tiên khi quán còn xếp theo từng khu: xếp chồng các khu từ trên xuống đúng như màn bán hàng (laneAreas),
 * bỏ hàng trống, vạch ngang suốt 12 cột giữa hai khu.
 */
export function canvasFromAreas(areas: TableArea[], tables: AreaTable[]): { tables: AreaPlacedTable[]; lines: FloorLine[] } {
  const placed: AreaTable[] = []
  const lines: FloorLine[] = []
  let y = 0
  for (const area of laneAreas(canvasGroups(layoutByArea(tables), areas))) {
    if (y > 0) lines.push({ dir: 'h', at: y, from: 0, to: LAYOUT_COLS - 1 })
    // Hai khu đã xoá gộp vào "Chưa phân khu" có thể đẩy bàn quá cột 12: dồn xuống hàng thêm ở cuối khu.
    const overflow: AreaPlacedTable[] = []
    for (const lane of area.lanes) {
      for (const t of lane.tables) {
        if (t.x < LAYOUT_COLS) placed.push({ ...t, pos_x: t.x, pos_y: y })
        else overflow.push(t)
      }
      y++
    }
    overflow.forEach((t, i) => placed.push({ ...t, pos_x: i % LAYOUT_COLS, pos_y: y + Math.floor(i / LAYOUT_COLS) }))
    y += Math.ceil(overflow.length / LAYOUT_COLS)
  }
  return { tables: placeOnCanvas(placed), lines: cleanLines(lines) }
}

/** Nháp của màn Xếp bàn: luôn là mặt sàn chung, chỉ khi Lưu mới đổi kiểu lưu của quán. */
export function arrangeDraft(snapshot: FloorSnapshot): FloorDraft {
  const canvas = snapshot.mode === 'canvas'
    ? { tables: placeOnCanvas(snapshot.tables), lines: snapshot.lines }
    : canvasFromAreas(snapshot.areas, snapshot.tables)
  return { version: snapshot.version, mode: 'canvas', areas: snapshot.areas, ...canvas }
}

/** Phần có bàn: tới cột và hàng cuối cùng có bàn. */
export function canvasSize(tables: { x: number; y: number }[]): { cols: number; rows: number } {
  return tables.reduce((s, t) => ({ cols: Math.max(s.cols, t.x + 1), rows: Math.max(s.rows, t.y + 1) }), { cols: 0, rows: 0 })
}

export type AreaLabel = { areaId: string | null; name: string; color: string | null; x: number; y: number }

/** Tên khu ghi phía trên bàn trên cùng bên trái của khu. */
export function areaLabels(groups: GridGroup[]): AreaLabel[] {
  return groups.map(({ areaId, name, color, tables }) => {
    const { x, y } = tables.reduce((a, b) => (b.y < a.y || (b.y === a.y && b.x < a.x) ? b : a))
    return { areaId, name, color, x, y }
  })
}

// ─── Vạch ───────────────────────────────────────────────────────────────────

export function sameLine(a: FloorLine, b: FloorLine): boolean {
  return a.dir === b.dir && a.at === b.at && a.from === b.from && a.to === b.to
}

/** Thêm vạch, gộp với các đoạn cùng khe đang chồng lên nhau hoặc nối đuôi nhau. */
export function addLine(lines: FloorLine[], line: FloorLine): FloorLine[] {
  const joins = (l: FloorLine) => l.dir === line.dir && l.at === line.at && l.from <= line.to + 1 && l.to >= line.from - 1
  const joined = [line, ...lines.filter(joins)]
  return [
    ...lines.filter(l => !joins(l)),
    { ...line, from: Math.min(...joined.map(l => l.from)), to: Math.max(...joined.map(l => l.to)) },
  ]
}

export function removeLine(lines: FloorLine[], line: FloorLine): FloorLine[] {
  return lines.filter(l => !sameLine(l, line))
}

// ─── Bề rộng khe ────────────────────────────────────────────────────────────

export type CanvasTracks = {
  cols: number
  rows: number
  /** Khe TRƯỚC từng cột / hàng (px). Phần tử 0 không phải khe thật: cột là 0, hàng chỉ có chỗ cho tên khu. */
  colGaps: number[]
  rowGaps: number[]
  /** Từ đỉnh khe hàng tới tâm vạch ngang: vạch nằm phía trên tên khu. */
  rowMids: number[]
  /** Vạch thấy được, đã cắt theo số cột / hàng đang vẽ. */
  lines: FloorLine[]
}

export function canvasTracks({ cols, rows, lines, labelRows }: {
  cols: number
  rows: number
  lines: FloorLine[]
  labelRows: number[]
}): CanvasTracks {
  const visible = lines.flatMap(l => {
    const [atMax, endMax] = l.dir === 'v' ? [cols - 1, rows - 1] : [rows - 1, cols - 1]
    return l.at <= atMax && l.from <= endMax ? [{ ...l, to: Math.min(l.to, endMax) }] : []
  })
  const gaps = (dir: FloorLine['dir'], n: number) => {
    const ruled = new Set(visible.filter(l => l.dir === dir).map(l => l.at))
    return Array.from({ length: n }, (_, i) => (i === 0 ? 0 : ruled.has(i) ? LINE_GAP : TILE_GAP))
  }
  const rowGaps = gaps('h', rows)
  const labelled = new Set(labelRows)
  return {
    cols,
    rows,
    colGaps: gaps('v', cols),
    rowGaps: rowGaps.map((gap, y) => gap + (labelled.has(y) ? LABEL_HEIGHT : 0)),
    rowMids: rowGaps.map(gap => gap / 2),
    lines: visible,
  }
}

export function canvasHeight(tracks: CanvasTracks, tileHeight: number): number {
  return tracks.rowGaps.reduce((sum, gap) => sum + gap + tileHeight, 0)
}

// ─── Kéo trên mặt sàn ───────────────────────────────────────────────────────

type Span = { start: number; end: number }
type Point = { x: number; y: number }
/** Vị trí thật của từng cột / hàng ô bàn (px, tính từ góc mặt sàn), đo lúc bắt đầu kéo. */
export type CanvasGeometry = { cols: Span[]; rows: Span[] }

/** Khe (1..n−1) có tâm gần vị trí `p` nhất; không có khe nào thì null. */
function nearestGap(spans: Span[], p: number): number | null {
  let best: number | null = null
  let distance = Infinity
  for (let i = 1; i < spans.length; i++) {
    const d = Math.abs((spans[i - 1].end + spans[i].start) / 2 - p)
    if (d < distance) { best = i; distance = d }
  }
  return best
}

/**
 * Nét kéo → vạch: hướng theo chiều kéo dài hơn, khe gần điểm BẮT ĐẦU nhất, phủ các ô đã kéo qua. Ô chỉ lấn chưa tới nửa
 * thì không tính (tay hay trượt quá vài px). Kéo dưới nửa ô thì coi như lỡ tay.
 */
export function lineFromDrag(geometry: CanvasGeometry, start: Point, end: Point): FloorLine | null {
  const vertical = Math.abs(end.y - start.y) >= Math.abs(end.x - start.x)
  const [across, along] = vertical ? [geometry.cols, geometry.rows] : [geometry.rows, geometry.cols]
  const at = nearestGap(across, vertical ? start.x : start.y)
  const [a, b] = vertical ? [start.y, end.y] : [start.x, end.x]
  const lo = Math.min(a, b), hi = Math.max(a, b)
  if (at === null || along.length === 0) return null
  const half = (along[0].end - along[0].start) / 2
  if (hi - lo < half) return null

  const covered = along.map(s => Math.min(hi, s.end) - Math.max(lo, s.start))
  const most = Math.max(...covered)
  if (most <= 0) return null
  const enough = Math.min(half, most) // vắt qua hai ô mà chưa ô nào quá nửa: lấy ô phủ nhiều nhất
  return { dir: vertical ? 'v' : 'h', at, from: covered.findIndex(c => c >= enough), to: covered.findLastIndex(c => c >= enough) }
}

/** Ô dưới con trỏ; trong khe thì ô gần hơn; ngoài mặt sàn thì null. */
export function cellAt(geometry: CanvasGeometry, p: Point): Point | null {
  const find = (spans: Span[], v: number) => {
    if (spans.length === 0 || v < spans[0].start || v > spans[spans.length - 1].end) return null
    const i = spans.findIndex((s, k) => k === spans.length - 1 || v < (s.end + spans[k + 1].start) / 2)
    return i
  }
  const x = find(geometry.cols, p.x), y = find(geometry.rows, p.y)
  return x === null || y === null ? null : { x, y }
}
