'use client'

// Tab "Sơ đồ" của POS vẽ theo khu và làn (Yên Garden 2026-12-28): mỗi hàng bàn trong Sắp xếp bàn là một làn, ô trống
// giữa hai bàn giữ chỗ, mọi làn chung số cột để bàn thẳng hàng. Chia làn ở lib/floor-lanes.ts, ở đây chỉ đo và vẽ.

import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { areaColorClasses, NO_AREA_MARK } from '@/lib/area-colors'
import type { AreaPlacedTable } from '@/lib/area-layout'
import { fitColumns, laneAreas, laneColumns, laneKeepsPlaces, TILE_GAP, TILE_MAX, type LaneArea } from '@/lib/floor-lanes'
import type { GridGroup } from '@/lib/pos-floor-grid'
import { cn } from '@/lib/utils'

/** Bề ngang nhãn khu bên trái (w-7). */
const LABEL_WIDTH = 28

export default function FloorLanes({
  groups,
  renderTile,
}: {
  groups: GridGroup[]
  renderTile: (table: AreaPlacedTable, area: LaneArea) => React.ReactNode
}) {
  const areas = useMemo(() => laneAreas(groups), [groups])
  const widest = laneColumns(areas, null)
  const root = useRef<HTMLDivElement>(null)
  // Giữ SỐ CỘT chứ không giữ bề ngang: kéo cửa sổ mà số cột không đổi thì không vẽ lại.
  const [measured, setMeasured] = useState<number | null>(null)
  // Layout effect: đo xong trước khi màn hình vẽ lần đầu, bàn không nhảy chỗ. Chỉ phụ thuộc làn dài nhất: `areas` đổi
  // theo mỗi nhịp đồng hồ của POS, phụ thuộc vào nó là dựng lại bộ đo 30 giây một lần.
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const measure = () => setMeasured(fitColumns(widest, el.clientWidth - LABEL_WIDTH - TILE_GAP))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [widest])
  const columns = measured ?? widest

  // Chiều cao 6 làn / 4 khu của Yên Garden: 6×120 + 2×11 + 3×13 = 781px, vừa khít màn quầy 1920×1080.
  // Đừng thêm margin / padding giữa các khu, các làn.
  return (
    <div ref={root}>
      {areas.map((area, i) => (
        <Fragment key={area.areaId ?? ''}>
          {i > 0 && <div aria-hidden="true" data-separator="area" className="mt-[5px] mb-[6px] h-[2px] bg-slate-400" />}
          <section aria-label={area.name} data-area-id={area.areaId ?? ''} className="flex" style={{ gap: TILE_GAP }}>
            <AreaLabel area={area} />
            <div className="min-w-0 flex-1">
              {area.lanes.map((lane, j) => {
                const keepsPlaces = laneKeepsPlaces(lane, columns)
                return (
                  <Fragment key={lane.y}>
                    {j > 0 && <div aria-hidden="true" data-separator="lane" className="mt-[5px] mb-[5px] h-px bg-slate-200" />}
                    <div
                      data-lane={lane.y}
                      className="grid"
                      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, ${TILE_MAX}px))`, gap: TILE_GAP }}
                    >
                      {lane.tables.map(table => (
                        <div key={table.id} style={keepsPlaces ? { gridColumnStart: table.x + 1 } : undefined}>
                          {renderTile(table, area)}
                        </div>
                      ))}
                    </div>
                  </Fragment>
                )
              })}
            </div>
          </section>
        </Fragment>
      ))}
    </div>
  )
}

/** Tên khu viết dọc, đọc từ dưới lên. Nằm tuyệt đối để tên dài bị cắt đuôi chứ không đẩy khu cao thêm. */
function AreaLabel({ area }: { area: LaneArea }) {
  const mark = area.areaId !== null ? areaColorClasses(area.color) : NO_AREA_MARK
  return (
    <div aria-hidden="true" title={area.name} className="relative w-7 shrink-0">
      <div className={cn('absolute inset-0 flex rotate-180 items-center justify-center gap-1.5 text-[14px] font-bold [writing-mode:vertical-rl]', mark.text)}>
        <span className={cn('size-2 shrink-0 rounded-full', mark.dot)} />
        <span className="truncate">{area.name}</span>
      </div>
    </div>
  )
}
