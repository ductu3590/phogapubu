'use client'

// Lưới ô bàn dày cho tab "Sơ đồ" của POS (màn Xếp bàn là floor-arrange.tsx).
// Thuần trình bày: nội dung ô do cha tính (gridTileView), hành động bấm do cha quyết (gridTileAction).
// Xem "Tất cả": đúng chỗ trên mặt sàn chung (FloorCanvas) nếu quán đã xếp kiểu đó, không thì theo khu và làn (FloorLanes);
// dải đỉnh ô là tên khách. Đang lọc trạng thái hoặc tìm bàn, hay mặt sàn chung trên điện thoại: lưới xếp
// liền không tiêu đề khu, ô 156×120 với dải tên khu ở đỉnh ô (bố cục B, spec 2026-11-17 §5.2). Màn đích 1920×1080.

import { useSyncExternalStore } from 'react'
import { Search } from 'lucide-react'
import { areaColorClasses, NO_AREA_MARK } from '@/lib/area-colors'
import type { AreaPlacedTable, FloorLine } from '@/lib/area-layout'
import { GRID_STATUS_LABEL, type GridGroup, type GridStatus, type gridAreaCounts } from '@/lib/pos-floor-grid'
import type { GridTileView } from '@/lib/pos-grid-tile'
import type { TrayAssignment } from '@/lib/tray-colors'
import { cn } from '@/lib/utils'
import FloorCanvas from './floor-canvas'
import FloorLanes from './floor-lanes'
import GridTile, { type TilePick } from './grid-tile'

const STATUS_ORDER: GridStatus[] = ['all', 'busy', 'free', 'pending', 'booked']

// Nút lọc cao ≥36px cho ngón tay.
const chip = (active: boolean) =>
  cn(
    'inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium transition-colors',
    active ? 'border-primary bg-primary text-white' : 'border-border-strong bg-surface text-foreground hover:bg-item-hover',
  )

export function FloorGridFilters({
  areaItems,
  areaFilter,
  onArea,
  counts,
  status,
  onStatus,
  query,
  onQuery,
}: {
  areaItems: ReturnType<typeof gridAreaCounts>
  areaFilter: string
  onArea: (v: string) => void
  counts: Record<GridStatus, number>
  status: GridStatus
  onStatus: (s: GridStatus) => void
  query: string
  onQuery: (q: string) => void
}) {
  return (
    // Chung một dòng với hàng tab (cha đặt vào cùng hàng flex-wrap); màn hẹp tự xuống dòng.
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
      {areaItems.length > 1 && (
        <select
          value={areaFilter}
          onChange={e => onArea(e.target.value)}
          aria-label="Lọc theo khu"
          className="min-h-9 cursor-pointer rounded-lg border border-border-strong bg-surface px-2.5 text-sm font-semibold text-foreground focus:border-orange-500 focus:ring-2 focus:ring-orange-200 focus:outline-none"
        >
          {areaItems.map(a => (
            <option key={a.value} value={a.value}>{`${a.label} (${a.count})`}</option>
          ))}
        </select>
      )}
      <div className="flex flex-wrap gap-1" role="group" aria-label="Lọc theo trạng thái">
        {STATUS_ORDER.map(s => (
          <button key={s} type="button" aria-pressed={status === s} onClick={() => onStatus(s)} className={chip(status === s)}>
            <span>{GRID_STATUS_LABEL[s]}</span>
            <span className="tabular opacity-80">{counts[s]}</span>
          </button>
        ))}
      </div>
      <label className="relative ml-auto min-w-28 flex-1 sm:max-w-48">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={e => onQuery(e.target.value)}
          placeholder="Tìm bàn…"
          aria-label="Tìm bàn"
          className="min-h-9 w-full rounded-lg border border-border-strong bg-surface pr-3 pl-8 text-sm"
        />
      </label>
    </div>
  )
}

const PHONE_QUERY = '(max-width: 767px)'
function subscribePhone(onChange: () => void) {
  const query = window.matchMedia(PHONE_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}
/** Server render coi như desktop; trình duyệt đọc matchMedia thật ngay lần vẽ đầu. */
function useIsPhone() {
  return useSyncExternalStore(subscribePhone, () => window.matchMedia(PHONE_QUERY).matches, () => false)
}

export default function FloorGrid({
  groups,
  lanes,
  canvasLines = null,
  tile,
  trayColor,
  selectedSessionId,
  pickedSessionIds,
  pickedTableIds,
  sessionIdOf,
  reservationMode,
  reservationTableIds,
  selectMode = false,
  disabledReason,
  pickOf,
  onTile,
}: {
  groups: GridGroup[]
  /** true = vẽ theo khu và làn, giữ chỗ từng bàn; false = lưới xếp liền (đang lọc / tìm). */
  lanes: boolean
  /** Có giá trị = vẽ đúng chỗ trên mặt sàn chung, kèm các vạch này; điện thoại thì vẫn lưới xếp liền. */
  canvasLines?: FloorLine[] | null
  tile: (tableId: string) => GridTileView
  /** Màu vạch mâm (tray.color.bar). Không truyền thì ô mâm chỉ có chữ "Mâm N". */
  trayColor?: (tableId: string) => TrayAssignment | undefined
  selectedSessionId: string | null
  pickedSessionIds: Set<string>
  pickedTableIds: Set<string>
  sessionIdOf: (tableId: string) => string | null
  reservationMode: boolean
  reservationTableIds: Set<string>
  /** Chế độ Ghép bàn trống: ô chọn được là nút bật/tắt (aria-pressed). */
  selectMode?: boolean
  disabledReason: (tableId: string) => string | null
  /** Đang thao tác bàn (chuyển / thêm / nhập / đổi): vai của từng ô. Không truyền = bình thường. */
  pickOf?: (tableId: string) => TilePick
  onTile: (tableId: string, modifier: boolean) => void
}) {
  const isPhone = useIsPhone()
  const canvas = isPhone ? null : canvasLines
  if (groups.length === 0) {
    return <p className="py-10 text-center text-sm text-muted">Không có bàn nào khớp bộ lọc.</p>
  }
  const renderTile = (table: AreaPlacedTable, area: Pick<GridGroup, 'areaId' | 'name' | 'color'>) => {
    const sessionId = sessionIdOf(table.id)
    return (
      <GridTile
        key={table.id}
        tableId={table.id}
        name={table.table_number}
        band={lanes || canvas ? 'guest' : 'area'}
        // Nhóm areaId null (chưa gán hoặc trỏ tới khu không còn, xem buildGridGroups) → chấm + chữ xám "Chưa phân khu".
        areaName={area.areaId !== null ? area.name : 'Chưa phân khu'}
        areaMark={area.areaId !== null ? areaColorClasses(area.color) : NO_AREA_MARK}
        view={tile(table.id)}
        tray={trayColor?.(table.id)}
        selected={selectedSessionId !== null && sessionId === selectedSessionId}
        picked={pickedTableIds.has(table.id) || (sessionId !== null && pickedSessionIds.has(sessionId))}
        reservationSelected={reservationMode && reservationTableIds.has(table.id)}
        disabledReason={disabledReason(table.id)}
        selectMode={selectMode}
        pick={pickOf?.(table.id) ?? null}
        onClick={e => onTile(table.id, e.ctrlKey || e.metaKey)}
      />
    )
  }
  if (canvas) return <FloorCanvas groups={groups} lines={canvas} renderTile={renderTile} />
  if (lanes) return <FloorLanes groups={groups} renderTile={renderTile} />
  // Làm phẳng các nhóm (thứ tự khu như buildGridGroups, Chưa phân khu cuối).
  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(156px, 1fr))', gap: '10px' }}>
      {groups.flatMap(g => g.tables.map(table => renderTile(table, g)))}
    </div>
  )
}
