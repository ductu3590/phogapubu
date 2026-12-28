'use client'

// Tab "Sơ đồ" của POS khi quán đã xếp bàn trên một mặt sàn chung (Yên Garden 2026-12-28): bàn đứng đúng cột, đúng hàng
// đã xếp, khe có vạch thì giãn ra. Phép tính ở lib/floor-canvas.ts. Các mảnh vẽ (lưới, vạch, tên khu) xuất ra để màn
// Xếp bàn (floor-arrange.tsx) dùng lại, hai màn khớp nhau từng khe.

import { useMemo, type CSSProperties } from 'react'
import { areaColorClasses, NO_AREA_MARK } from '@/lib/area-colors'
import type { AreaPlacedTable, FloorLine } from '@/lib/area-layout'
import { areaLabels, canvasSize, canvasTracks, LABEL_HEIGHT, TILE_HEIGHT, type AreaLabel, type CanvasTracks } from '@/lib/floor-canvas'
import { TILE_MAX, TILE_MIN } from '@/lib/floor-lanes'
import type { GridGroup } from '@/lib/pos-floor-grid'
import { cn } from '@/lib/utils'

// Lưới CSS xen kẽ "khe, ô, khe, ô…": khe trước cột x là rãnh 2x+1, ô cột x là rãnh 2x+2 (hàng cũng vậy).

export function canvasGridStyle(tracks: CanvasTracks, tileMin: number, tileHeight: number): CSSProperties {
  return {
    gridTemplateColumns: tracks.colGaps.map(gap => `${gap}px minmax(${tileMin}px, ${TILE_MAX}px)`).join(' '),
    gridTemplateRows: tracks.rowGaps.map(gap => `${gap}px ${tileHeight}px`).join(' '),
  }
}

export const cellStyle = (x: number, y: number): CSSProperties => ({ gridColumn: 2 * x + 2, gridRow: 2 * y + 2 })

/** Vùng của một vạch: trọn bề ngang khe, hai đầu chạy tới tâm khe kế bên để vạch ngang và dọc chạm góc nhau. */
export function lineStyle(line: FloorLine, tracks: CanvasTracks): CSSProperties {
  const { at, from, to } = line
  // Trừ thêm 1px = nửa bề dày vạch, để góc chữ L không hở.
  if (line.dir === 'v') {
    const last = to + 1 >= tracks.rows
    return {
      gridColumn: 2 * at + 1,
      gridRow: `${2 * from + 1} / ${2 * to + (last ? 3 : 4)}`,
      marginTop: from === 0 ? 0 : tracks.rowMids[from] - 1,
      marginBottom: last ? 0 : tracks.rowGaps[to + 1] - tracks.rowMids[to + 1] - 1,
    }
  }
  const last = to + 1 >= tracks.cols
  return {
    gridRow: 2 * at + 1,
    gridColumn: `${2 * from + 1} / ${2 * to + (last ? 3 : 4)}`,
    alignSelf: 'start',
    height: tracks.rowMids[at] * 2,
    marginLeft: from === 0 ? 0 : tracks.colGaps[from] / 2 - 1,
    marginRight: last ? 0 : tracks.colGaps[to + 1] / 2 - 1,
  }
}

export const lineKey = (l: FloorLine) => `${l.dir}:${l.at}:${l.from}-${l.to}`

/** Vạch chỉ để nhìn. `preview` = nét đang kéo ở màn Xếp bàn. */
export function LineMark({ line, tracks, preview = false }: { line: FloorLine; tracks: CanvasTracks; preview?: boolean }) {
  return (
    <div
      aria-hidden="true"
      data-line={preview ? undefined : lineKey(line)}
      data-line-preview={preview ? lineKey(line) : undefined}
      style={lineStyle(line, tracks)}
      className="pointer-events-none z-10 flex items-center justify-center"
    >
      <LineStroke dir={line.dir} className={preview ? 'bg-primary' : 'bg-slate-400'} />
    </div>
  )
}

export function LineStroke({ dir, className }: { dir: FloorLine['dir']; className: string }) {
  return <span className={cn('block rounded-full', dir === 'v' ? 'h-full w-[2px]' : 'h-[2px] w-full', className)} />
}

/** Tên khu trong khe phía trên bàn trên cùng bên trái; dài quá thì cắt trước tên khu kế bên hoặc trước vạch dọc. */
export function AreaLabels({ labels, tracks }: { labels: AreaLabel[]; tracks: CanvasTracks }) {
  return labels.map(({ areaId, name, color, x, y }) => {
    const mark = areaId !== null ? areaColorClasses(color) : NO_AREA_MARK
    const end = Math.min(
      tracks.cols,
      ...labels.filter(l => l.y === y && l.x > x).map(l => l.x),
      ...tracks.lines.filter(l => l.dir === 'v' && l.at > x && l.from <= y && l.to >= y).map(l => l.at),
    )
    return (
      <div
        key={areaId ?? ''}
        data-area-label={areaId ?? ''}
        title={name}
        style={{ gridRow: 2 * y + 1, gridColumn: `${2 * x + 2} / ${2 * end + 1}`, height: LABEL_HEIGHT }}
        className={cn('flex min-w-0 items-center gap-1.5 self-end px-0.5 text-[14px] leading-5 font-bold', mark.text)}
      >
        <span className={cn('size-2 shrink-0 rounded-full', mark.dot)} aria-hidden />
        <span className="truncate">{name}</span>
      </div>
    )
  })
}

export default function FloorCanvas({ groups, lines, renderTile }: {
  groups: GridGroup[]
  lines: FloorLine[]
  renderTile: (table: AreaPlacedTable, area: GridGroup) => React.ReactNode
}) {
  // Thứ tự trong DOM (phím Tab, trình đọc màn hình) theo hàng rồi cột như mắt nhìn, không theo khu.
  const tiles = useMemo(
    () => groups.flatMap(area => area.tables.map(table => ({ table, area }))).sort((a, b) => a.table.y - b.table.y || a.table.x - b.table.x),
    [groups],
  )
  const labels = useMemo(() => areaLabels(groups), [groups])
  const tracks = useMemo(
    () => canvasTracks({ ...canvasSize(tiles.map(t => t.table)), lines, labelRows: labels.map(l => l.y) }),
    [tiles, labels, lines],
  )

  // Chiều cao Yên Garden (6 hàng, tên khu ở hàng đầu): 20 + 6×120 + 5×8 = 780px, vừa khít màn quầy 1920×1080.
  // Ô hẹp nhất 104px; không đủ chỗ thì khung cuộn của cha cuộn ngang. Còn chỗ thì ô giãn tới TILE_MAX, mặt sàn dồn trái.
  return (
    <div data-floor-canvas="sales" className="grid" style={canvasGridStyle(tracks, TILE_MIN, TILE_HEIGHT)}>
      <AreaLabels labels={labels} tracks={tracks} />
      {tiles.map(({ table, area }) => (
        <div key={table.id} data-floor-cell={`${table.x},${table.y}`} style={cellStyle(table.x, table.y)} className="min-w-0">
          {renderTile(table, area)}
        </div>
      ))}
      {tracks.lines.map(line => <LineMark key={lineKey(line)} line={line} tracks={tracks} />)}
    </div>
  )
}
