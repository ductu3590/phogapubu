// Chia bàn của tab "Sơ đồ" trên POS theo khu và làn (mỗi hàng y là một làn) — logic thuần, không đụng React.

import type { AreaPlacedTable } from '@/lib/area-layout'
import { normalizeTableSearch, type GridGroup, type GridStatus } from '@/lib/pos-floor-grid'

export const TILE_MIN = 104, TILE_MAX = 200, TILE_GAP = 8

/** span = số cột làn chiếm khi giữ nguyên chỗ (x lớn nhất + 1). */
export type Lane = { y: number; tables: AreaPlacedTable[]; span: number }
export type LaneArea = { areaId: string | null; name: string; color: string | null; lanes: Lane[] }

/** Đang lọc hoặc tìm thì bàn dồn lại, không giữ chỗ theo làn. */
export function usesLanes(status: GridStatus, query: string): boolean {
  return status === 'all' && normalizeTableSearch(query) === ''
}

const byName = (a: AreaPlacedTable, b: AreaPlacedTable) =>
  a.table_number.localeCompare(b.table_number, 'vi', { numeric: true, sensitivity: 'base' })

/**
 * Nhóm "Chưa phân khu" gộp bàn không khu với bàn của khu đã xoá, mà layoutByArea xếp chỗ riêng theo từng area_id,
 * nên hai bàn có thể chung một ô. Bàn đứng sau theo tên dời sang cột trống kế tiếp bên phải trong cùng làn
 * (được vượt quá 12 cột — laneKeepsPlaces sẽ quyết định có giữ chỗ không). Không sửa đầu vào.
 */
function toLane(y: number, tables: AreaPlacedTable[]): Lane {
  const taken = new Set<number>()
  const kept: AreaPlacedTable[] = []
  const clashed: AreaPlacedTable[] = []
  // Giữ chỗ trước cho bàn đầu tiên của mỗi ô, để bàn bị dời không đẩy bàn không trùng.
  for (const t of [...tables].sort(byName)) {
    if (taken.has(t.x)) clashed.push(t)
    else { taken.add(t.x); kept.push(t) }
  }
  for (const t of clashed) {
    let x = t.x + 1
    while (taken.has(x)) x++
    taken.add(x)
    kept.push({ ...t, x })
  }
  kept.sort((a, b) => a.x - b.x)
  return { y, tables: kept, span: Math.max(...taken) + 1 }
}

/** Giữ thứ tự khu của buildGridGroups; trong khu, làn theo y tăng dần, hàng không có bàn bị bỏ. */
export function laneAreas(groups: GridGroup[]): LaneArea[] {
  return groups.map(({ areaId, name, color, tables }) => ({
    areaId,
    name,
    color,
    lanes: [...new Set(tables.map(t => t.y))]
      .sort((a, b) => a - b)
      .map(y => toLane(y, tables.filter(t => t.y === y))),
  }))
}

/** Số cột chung cho mọi làn để bàn thẳng hàng nhau. width = null khi chưa đo được bề rộng. */
export function laneColumns(areas: LaneArea[], width: number | null): number {
  return fitColumns(Math.max(1, ...areas.flatMap(a => a.lanes.map(l => l.span))), width)
}

/** Phần tính của laneColumns khi đã biết làn dài nhất. */
export function fitColumns(widest: number, width: number | null): number {
  if (width === null) return widest
  return Math.min(widest, Math.max(1, Math.floor((width + TILE_GAP) / (TILE_MIN + TILE_GAP))))
}

/** Làn vừa số cột thì đặt bàn đúng cột x + 1; không thì xếp lần lượt và xuống dòng. */
export function laneKeepsPlaces(lane: Lane, columns: number): boolean {
  return lane.span <= columns
}
