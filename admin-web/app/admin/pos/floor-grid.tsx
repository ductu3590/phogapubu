'use client'

// Lưới ô bàn dày cho tab "Sơ đồ" của POS (thay cho FloorMap ở chế độ xem; FloorMap vẫn dùng cho Sắp xếp bàn).
// Thuần trình bày: nội dung ô do cha tính (gridTileView), hành động bấm do cha quyết (gridTileAction).
// Bố cục B "Màn quầy" (spec 2026-11-17 §5.2): màn đích 1920×1080, lưới xếp liền không tiêu đề khu, ô To 156×120
// với dải tên khu ở đỉnh ô (thay chấm màu khu).

import { BellRing, Clock, Search } from 'lucide-react'
import { STATUS_TONE_CLASSES, TABLE_STATE } from '@/components/ui/status'
import { areaColorClasses, NO_AREA_MARK } from '@/lib/area-colors'
import { GRID_STATUS_LABEL, type GridGroup, type GridStatus, type gridAreaCounts } from '@/lib/pos-floor-grid'
import type { GridTileView } from '@/lib/pos-grid-tile'
import { guestLabel } from '@/lib/session-guest'
import type { TrayAssignment } from '@/lib/tray-colors'
import { cn } from '@/lib/utils'

const dong = (n: number) => n.toLocaleString('vi-VN') + 'đ'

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

export default function FloorGrid({
  groups,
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
  onTile,
}: {
  groups: GridGroup[]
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
  onTile: (tableId: string, modifier: boolean) => void
}) {
  if (groups.length === 0) {
    return <p className="py-10 text-center text-sm text-muted">Không có bàn nào khớp bộ lọc.</p>
  }
  // Làm phẳng các nhóm (thứ tự khu như buildGridGroups, Chưa phân khu cuối). Dải tên khu: chấm + chữ theo màu khu;
  // nhóm areaId null (chưa gán hoặc trỏ tới khu không còn, xem buildGridGroups) → chấm + chữ xám "Chưa phân khu".
  const cells = groups.flatMap(g => g.tables.map(table => ({
    table,
    areaName: g.areaId !== null ? g.name : 'Chưa phân khu',
    areaMark: g.areaId !== null ? areaColorClasses(g.color) : NO_AREA_MARK,
  })))
  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(156px, 1fr))', gap: '10px' }}>
      {cells.map(({ table, areaName, areaMark }) => {
        const sessionId = sessionIdOf(table.id)
        return (
          <GridTile
            key={table.id}
            tableId={table.id}
            name={table.table_number}
            areaName={areaName}
            areaMark={areaMark}
            view={tile(table.id)}
            tray={trayColor?.(table.id)}
            selected={selectedSessionId !== null && sessionId === selectedSessionId}
            picked={pickedTableIds.has(table.id) || (sessionId !== null && pickedSessionIds.has(sessionId))}
            reservationSelected={reservationMode && reservationTableIds.has(table.id)}
            disabledReason={disabledReason(table.id)}
            selectMode={selectMode}
            onClick={e => onTile(table.id, e.ctrlKey || e.metaKey)}
          />
        )
      })}
    </div>
  )
}

function GridTile({
  tableId,
  name,
  areaName,
  areaMark,
  view,
  tray,
  selected,
  picked,
  reservationSelected,
  disabledReason,
  selectMode,
  onClick,
}: {
  tableId: string
  name: string
  areaName: string
  areaMark: { dot: string; text: string }
  view: GridTileView
  tray: TrayAssignment | undefined
  selected: boolean
  picked: boolean
  reservationSelected: boolean
  disabledReason: string | null
  selectMode: boolean
  onClick: (e: React.MouseEvent) => void
}) {
  const { label, tone } = TABLE_STATE[view.visual]
  const hasSession = view.money !== null
  const nen = view.visual === 'free' ? 'border-slate-200 bg-white' : STATUS_TONE_CLASSES[tone].badge
  // Ưu tiên viền (spec §5.3): chọn bàn cho đặt bàn > bill đang mở (đậm) > đang tick (cam) > chờ duyệt (vàng).
  // Chờ duyệt vẫn nổi nhờ chấm nháy + nhãn "Chờ duyệt · N"; ở chế độ gộp thu ngân phải thấy ô nào đã tick.
  const vien = reservationSelected
    ? 'ring-2 ring-info-dot'
    : selected
      ? 'ring-2 ring-foreground'
      : picked
        ? 'ring-2 ring-primary'
        : view.pending > 0
          ? 'ring-2 ring-amber-500'
          : ''
  // Vừa chờ duyệt vừa gọi NV: nhãn "Chờ duyệt · N" cần đủ chỗ → Gọi NV chỉ còn icon chuông đỏ ở dòng tên.
  const callingIconOnly = view.calling && view.pending > 0
  const statusText = view.pending > 0
    ? `${label} · ${view.pending}`
    : !hasSession && view.heldAt
      ? `Đặt ${view.heldAt}`
      : label
  const { guest } = view
  const guestText = guest ? guestLabel(guest) : null

  return (
    <button
      type="button"
      data-table-id={tableId}
      data-visual-state={view.visual}
      disabled={disabledReason !== null}
      aria-pressed={selectMode && disabledReason === null ? picked : undefined}
      aria-label={
        disabledReason
          ? `${name}: ${disabledReason}`
          : `${name}: ${statusText}${guestText ? `, ${guestText}` : ''}${view.calling ? ', đang gọi nhân viên' : ''}`
      }
      title={disabledReason ?? (guestText ? `${name} · ${statusText} · ${guestText}` : name)}
      onClick={onClick}
      className={cn(
        // 120px = viền 2 + pt 26 (dải khu 22 nằm trong) + 4 dòng 78 (tên 22 · tiền 20 · giờ ngồi 18 · nhãn 18) + pb 6 = 112,
        // dư 8px. Bàn có tên khách: dòng 2 = tên + số khách, giờ ngồi lên cạnh tên bàn, tiền xuống dòng 3. Không cao hơn: 1920×1080 có cột phải thì 6 hàng × 120 vừa khít 43 bàn (128px hụt ~32px, Playwright đo).
        // Dải nằm tuyệt đối ở đỉnh (ô overflow-hidden nên dải ăn sát mép bo); nội dung chừa pt-[26px] bên dưới dải.
        'relative flex h-[120px] w-full flex-col justify-between overflow-hidden rounded-xl border px-2 pt-[26px] pb-1.5 text-left transition-colors',
        nen,
        tray?.color.bar,
        vien,
        disabledReason ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:brightness-95',
      )}
    >
      {/* Dải tên khu (phương án B, anh Tú 2026-11-17): KHÔNG nền màu — chấm màu khu + tên khu chữ màu, gạch mảnh xám,
          để màu trạng thái của ô nổi lên. aria-hidden vì aria-label của nút đã đủ (e2e dựa vào đó); tên dài thì cắt + title. */}
      <span
        aria-hidden="true"
        title={areaName}
        className={cn('absolute inset-x-0 top-0 flex h-[22px] items-center gap-1.5 border-b border-b-slate-100 px-2 text-[12px] font-semibold', areaMark.text)}
      >
        <span className={cn('size-2 shrink-0 rounded-full', areaMark.dot)} />
        <span className="truncate">{areaName}</span>
      </span>
      {view.pending > 0 && (
        // Chấm nháy chờ duyệt nằm dưới dải khu, không đè chữ tên khu.
        <span className="absolute top-[32px] right-2 flex size-2.5" aria-hidden>
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-amber-400 opacity-75 motion-reduce:animate-none" />
          <span className="relative inline-flex size-2.5 rounded-full bg-amber-500" />
        </span>
      )}
      <span className="min-w-0">
        <span className={cn('flex min-w-0 items-center gap-1', view.pending > 0 && 'pr-3')}>
          <span className={cn('min-w-0 flex-1 truncate text-[18px] leading-[22px] font-bold', hasSession ? 'text-slate-900' : 'text-slate-600')}>{name}</span>
          {callingIconOnly && (
            <span
              role="img"
              aria-label="Đang gọi nhân viên"
              title="Đang gọi nhân viên"
              className={cn('inline-flex size-5 shrink-0 items-center justify-center rounded border', STATUS_TONE_CLASSES.critical.solid)}
            >
              <BellRing className="size-3" aria-hidden />
            </span>
          )}
          {hasSession && guest && <span className="shrink-0 text-[14px] text-muted tabular">{view.seated}</span>}
        </span>
        {guest ? (
          // Khách đặt giữ nguyên chỗ từ lúc "Đã đặt" sang "Đang phục vụ". Tên dài thì cắt tên, số khách luôn còn.
          <span className="flex min-w-0 items-baseline gap-1 text-[15px] leading-5 font-semibold text-slate-900">
            <span className="truncate">{guest.name}</span>
            {guest.count && <span className="shrink-0 text-[14px] font-medium tabular">· {guest.count} khách</span>}
          </span>
        ) : hasSession ? (
          <span className="block truncate text-[17px] leading-5 font-bold text-slate-900 tabular">{dong(view.money ?? 0)}</span>
        ) : null}
      </span>
      <span className="min-w-0">
        {hasSession ? (
          <span className="flex items-center justify-between gap-1 text-[14px] leading-[18px] text-muted tabular">
            {guest
              ? <span className="truncate text-[17px] font-bold text-slate-900">{dong(view.money ?? 0)}</span>
              : <span className="truncate">{view.seated}</span>}
            {view.trayIndex !== null && (
              <span className={cn('truncate font-medium', tray ? tray.color.label : '')}>{`Mâm ${view.trayIndex}`}</span>
            )}
          </span>
        ) : null}
        <span className="flex items-center gap-1">
          <span className={cn('inline-flex min-w-0 items-center gap-1 rounded-md border px-1 text-[14px] leading-[18px] font-bold', STATUS_TONE_CLASSES[tone].solid)}>
            {view.visual === 'booked' && <Clock className="size-3.5 shrink-0" aria-hidden />}
            <span className="truncate">{statusText}</span>
          </span>
          {view.calling && !callingIconOnly && (
            <span className={cn('inline-flex shrink-0 items-center gap-0.5 rounded-md border px-1 text-[14px] leading-[18px] font-bold', STATUS_TONE_CLASSES.critical.solid)}>
              <BellRing className="size-3" aria-hidden />
              Gọi NV
            </span>
          )}
        </span>
      </span>
    </button>
  )
}
