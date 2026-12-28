import { layoutTables, type LayoutTable, type PlacedTable } from './table-layout'

export type TableArea = { id: string; name: string; color?: string }
export type AreaTable = LayoutTable & { area_id: string | null }
export type AreaPlacedTable = PlacedTable & { area_id: string | null }
/** Cách lưu chỗ bàn: mỗi khu một lưới riêng, hoặc mọi bàn chung một mặt sàn (stores.table_layout_mode, mig 163). */
export type FloorMode = 'areas' | 'canvas'
/**
 * Một đoạn vạch kẻ trên mặt sàn chung.
 * v: khe TRƯỚC cột `at` (1..11), chạy từ hàng `from` tới hàng `to` (tính cả hai đầu, 0..199).
 * h: khe TRƯỚC hàng `at` (1..199), chạy từ cột `from` tới cột `to` (0..11).
 */
export type FloorLine = { dir: 'v' | 'h'; at: number; from: number; to: number }
type FloorLayout<T> = { version: number; mode: FloorMode; lines: FloorLine[]; areas: TableArea[]; tables: T[] }
export type FloorSnapshot = FloorLayout<AreaTable>
export type FloorDraft = FloorLayout<AreaPlacedTable>

export function layoutByArea(tables: AreaTable[]): AreaPlacedTable[] {
  return [...new Set(tables.map(t => t.area_id))].flatMap(areaId =>
    layoutTables(tables.filter(t => t.area_id === areaId)).map(t => ({ ...t, area_id: areaId })),
  )
}

/** Tab khu trên sơ đồ POS (2026-10-08, anh Tú: bỏ tab "Chưa phân khu"). Tab đó CHỈ hiện khi còn bàn
 *  chưa có khu — ẩn hẳn thì những bàn ấy không còn chỗ nào hiện trên sơ đồ. */
export function areaTabs(areas: TableArea[], tables: Array<{ area_id: string | null }>): Array<TableArea | { id: null; name: string; color?: undefined }> {
  const hasLoose = tables.some(t => !t.area_id)
  return [...(hasLoose ? [{ id: null, name: 'Chưa phân khu' } as const] : []), ...areas]
}

/** Khu đang chọn còn hợp lệ không; không thì về "Chưa phân khu" (nếu còn bàn chưa có khu) hoặc khu đầu tiên. */
export function pickAreaId(current: string | null, snapshot: { areas: TableArea[]; tables: Array<{ area_id: string | null }> }): string | null {
  const hasLoose = snapshot.tables.some(t => !t.area_id)
  if (current === null) return hasLoose ? null : snapshot.areas[0]?.id ?? null
  if (snapshot.areas.some(a => a.id === current)) return current
  return hasLoose ? null : snapshot.areas[0]?.id ?? null
}
