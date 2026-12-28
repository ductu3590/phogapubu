'use client'

// Màn Xếp bàn của POS (chủ quán): toàn bộ bàn trên một mặt sàn 12 cột, kéo thả để đổi chỗ, kẻ vạch vào khe để tạo
// khoảng trống. Khe, vạch, tên khu vẽ bằng đúng các mảnh của màn bán hàng (floor-canvas.tsx), chỉ khác ô bàn thấp hơn.

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Eraser, Move, PencilLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/feedback'
import { STATUS_TONE_CLASSES, TABLE_STATE } from '@/components/ui/status'
import { areaColorClasses, NO_AREA_MARK } from '@/lib/area-colors'
import type { AreaPlacedTable, FloorLine, TableArea } from '@/lib/area-layout'
import {
  areaLabels, CANVAS_ROWS, canvasGroups, canvasSize, canvasTracks, cellAt, lineFromDrag, sameLine, type CanvasGeometry, type CanvasTracks,
} from '@/lib/floor-canvas'
import { LAYOUT_COLS } from '@/lib/table-layout'
import { cn } from '@/lib/utils'
import AreaControls from './area-controls'
import { AreaLabels, canvasGridStyle, cellStyle, lineKey, LineMark, LineStroke, lineStyle } from './floor-canvas'
import type { FloorController } from './use-floor-layout'

export type ArrangeTool = 'move' | 'line'

// Ô thấp (tên bàn, khu, có khách) để 7 hàng của Yên Garden nằm trọn màn quầy 1920×1080.
const ARRANGE_TILE_HEIGHT = 72
const ARRANGE_TILE_MIN = 80

const TOOLS = [
  { value: 'move', label: 'Kéo bàn', icon: Move, hint: 'Kéo bàn tới ô mới, thả lên bàn khác để đổi chỗ. Dùng bàn phím: phím Tab để chọn bàn, phím mũi tên để di chuyển.' },
  { value: 'line', label: 'Kẻ vạch', icon: PencilLine, hint: 'Kéo dọc theo khe giữa các bàn để kẻ vạch, khe sẽ giãn ra. Bấm vào vạch để xoá.' },
] as const

export default function FloorArrange({ floor, occupied }: {
  floor: FloorController
  /** Bàn đang có khách. */
  occupied: { has(tableId: string): boolean }
}) {
  const [tool, setTool] = useState<ArrangeTool>('move')
  const scroller = useRef<HTMLDivElement>(null)
  const { draft } = floor
  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-auto">
      <AreaControls floor={floor} />
      {/* Dính ở đỉnh: cuộn xuống hàng cuối vẫn đổi được công cụ, và là chỗ cho ngón tay cuộn trang. */}
      <div className="sticky top-0 z-20 border-b border-border bg-surface px-4 py-2 md:px-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div role="group" aria-label="Công cụ xếp bàn" className="inline-flex rounded-lg bg-slate-100 p-1">
            {TOOLS.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                aria-pressed={tool === value}
                onClick={() => setTool(value)}
                className={cn(
                  'inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm font-semibold transition-colors',
                  tool === value ? 'bg-orange-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900',
                )}
              >
                <Icon className="size-4" aria-hidden />{label}
              </button>
            ))}
          </div>
          {tool === 'line' && (
            <Button icon={<Eraser />} disabled={floor.saving || draft.lines.length === 0} onClick={floor.clearLines}>Xoá hết vạch</Button>
          )}
          <p className="min-w-60 flex-1 text-sm text-muted">{TOOLS.find(t => t.value === tool)!.hint}</p>
        </div>
        {floor.error && <p role="alert" className="mt-2 text-sm text-error-text">{floor.error}</p>}
        {floor.notice && <p role="status" className="mt-2 text-sm text-info">{floor.notice}</p>}
      </div>
      {draft.tables.length === 0
        ? <EmptyState className="p-4 text-left md:p-5">Quán chưa có bàn nào để xếp.</EmptyState>
        : (
          <ArrangeCanvas
            tables={draft.tables}
            areas={draft.areas}
            lines={draft.lines}
            tool={tool}
            locked={floor.saving}
            occupied={occupied}
            scroller={scroller}
            onMove={floor.move}
            onAddLine={floor.addLine}
            onRemoveLine={floor.removeLine}
          />
        )}
    </div>
  )
}

type Point = { x: number; y: number }
type Gesture = {
  kind: 'table' | 'line' | 'pan'
  tableId: string
  pointerId: number
  geometry: CanvasGeometry
  /** Điểm bắt đầu tính từ góc mặt sàn, nên cuộn trong lúc kéo không làm lệch. */
  start: Point
  startClient: Point
  startScroll: { left: number; top: number }
  last: Point
  moved: boolean
}
type Drag = { kind: 'table'; id: string; over: Point | null } | { kind: 'line'; line: FloorLine | null }

/** Đo vị trí thật của từng cột, từng hàng ô bàn từ các ô nền ở cột đầu và hàng đầu. */
function measure(grid: HTMLElement, tracks: CanvasTracks): CanvasGeometry {
  const origin = grid.getBoundingClientRect()
  const rect = (x: number, y: number) => grid.querySelector(`[data-floor-cell="${x},${y}"]`)!.getBoundingClientRect()
  return {
    cols: Array.from({ length: tracks.cols }, (_, x) => rect(x, 0)).map(r => ({ start: r.left - origin.left, end: r.right - origin.left })),
    rows: Array.from({ length: tracks.rows }, (_, y) => rect(0, y)).map(r => ({ start: r.top - origin.top, end: r.bottom - origin.top })),
  }
}

const DRAG_THRESHOLD = 5
/** Kéo tới gần mép khung cuộn thì tự cuộn. Mép trên tính cả thanh công cụ dính ở đỉnh. */
const EDGE = 48, EDGE_TOP = 104, SCROLL_STEP = 10

const samePoint = (a: Point | null, b: Point | null) => a === b || (a !== null && b !== null && a.x === b.x && a.y === b.y)

export function ArrangeCanvas({ tables, areas, lines, tool, locked = false, occupied, scroller, onMove, onAddLine, onRemoveLine }: {
  tables: AreaPlacedTable[]
  areas: TableArea[]
  lines: FloorLine[]
  tool: ArrangeTool
  locked?: boolean
  occupied: { has(tableId: string): boolean }
  /** Khung cuộn dọc của cả màn (cuộn ngang là khung riêng ngay trong đây). */
  scroller?: RefObject<HTMLDivElement | null>
  onMove: (tableId: string, x: number, y: number) => void
  onAddLine: (line: FloorLine) => void
  onRemoveLine: (line: FloorLine) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const frame = useRef(0)
  const [drag, setDrag] = useState<Drag | null>(null)

  const groups = useMemo(() => canvasGroups(tables, areas), [tables, areas])
  const labels = useMemo(() => areaLabels(groups), [groups])
  const areaOf = useMemo(() => new Map(groups.flatMap(g => g.tables.map(t => [t.id, g] as const))), [groups])
  const tracks = useMemo(() => {
    // Thêm một hàng trống để kéo bàn xuống dưới; vạch nằm ngoài phần có bàn vẫn vẽ ra để còn xoá được.
    const lineRows = lines.map(l => (l.dir === 'v' ? l.to : l.at) + 1)
    const rows = Math.min(CANVAS_ROWS, Math.max(canvasSize(tables).rows + 1, ...lineRows))
    return canvasTracks({ cols: LAYOUT_COLS, rows, lines, labelRows: labels.map(l => l.y) })
  }, [tables, lines, labels])
  const byCell = new Map(tables.map(t => [`${t.x},${t.y}`, t]))

  // ─── Kéo ──────────────────────────────────────────────────────────────────
  const stop = () => {
    cancelAnimationFrame(frame.current)
    gesture.current = null
    setDrag(null)
  }

  /** Điểm con trỏ tính từ góc mặt sàn, đo lại mỗi lần vì trang có thể vừa cuộn. */
  const pointer = (g: Gesture): Point => {
    const origin = grid.current!.getBoundingClientRect()
    return { x: g.last.x - origin.left, y: g.last.y - origin.top }
  }

  const update = (g: Gesture) => {
    if (g.kind === 'pan') {
      if (scroller?.current) scroller.current.scrollTop = g.startScroll.top - (g.last.y - g.startClient.y)
      if (box.current) box.current.scrollLeft = g.startScroll.left - (g.last.x - g.startClient.x)
    } else if (g.kind === 'table') {
      const over = cellAt(g.geometry, pointer(g))
      setDrag(prev => (prev?.kind === 'table' && samePoint(prev.over, over) ? prev : { kind: 'table', id: g.tableId, over }))
    } else {
      const line = lineFromDrag(g.geometry, g.start, pointer(g))
      setDrag(prev => (prev?.kind === 'line' && (prev.line === line || (prev.line && line && sameLine(prev.line, line))) ? prev : { kind: 'line', line }))
    }
  }

  const autoScroll = () => {
    const g = gesture.current
    if (!g) return
    const near = (value: number, start: number, end: number, startEdge: number) =>
      value > end - EDGE ? SCROLL_STEP : value < start + startEdge ? -SCROLL_STEP : 0
    const vertical = scroller?.current, horizontal = box.current
    if (vertical) {
      const r = vertical.getBoundingClientRect()
      vertical.scrollTop += near(g.last.y, r.top, r.bottom, EDGE_TOP)
    }
    if (horizontal) {
      const r = horizontal.getBoundingClientRect()
      horizontal.scrollLeft += near(g.last.x, r.left, r.right, EDGE)
    }
    update(g)
    frame.current = requestAnimationFrame(autoScroll)
  }

  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  // Esc bỏ nét đang kéo. Không nhả con trỏ: nhả ra thì lúc buông tay cú bấm rơi vào vạch bên dưới và xoá mất nó.
  const dragging = drag !== null
  useEffect(() => {
    if (!dragging) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); stop() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dragging])

  const removeLine = (line: FloorLine, byKeyboard: boolean) => {
    if (locked) return
    onRemoveLine(line)
    // Vạch vừa xoá mất khỏi trang: đưa tiêu điểm sang vạch còn lại để xoá tiếp bằng phím.
    if (byKeyboard) requestAnimationFrame(() => (grid.current?.querySelector<HTMLElement>('button[data-line]') ?? grid.current)?.focus())
  }

  return (
    <div ref={box} data-floor-scroll className="overflow-x-auto p-4 md:p-5">
      <div
        ref={grid}
        tabIndex={-1}
        data-floor-canvas="arrange"
        data-tool={tool}
        className={cn('grid touch-none outline-none select-none', tool === 'line' && 'cursor-crosshair')}
        style={canvasGridStyle(tracks, ARRANGE_TILE_MIN, ARRANGE_TILE_HEIGHT)}
        onPointerDown={e => {
          if (locked || !e.isPrimary || e.button !== 0) return
          const target = e.target as HTMLElement
          const tile = target.closest<HTMLElement>('[data-table-id]')
          // Ngón tay kéo trên ô trống thì cuộn mặt sàn (touch-action none nên trình duyệt không tự cuộn).
          const kind = tool === 'line' ? 'line' : tile ? 'table' : e.pointerType !== 'mouse' ? 'pan' : null
          if (!kind) return
          cancelAnimationFrame(frame.current)
          const origin = e.currentTarget.getBoundingClientRect()
          const client = { x: e.clientX, y: e.clientY }
          gesture.current = {
            kind, tableId: tile?.dataset.tableId ?? '', pointerId: e.pointerId, geometry: measure(e.currentTarget, tracks),
            start: { x: client.x - origin.left, y: client.y - origin.top }, startClient: client, last: client, moved: false,
            startScroll: { left: box.current?.scrollLeft ?? 0, top: scroller?.current?.scrollTop ?? 0 },
          }
          // Bấm xuống trên một vạch: chưa giữ con trỏ vội, để bấm tại chỗ vẫn là bấm nút xoá.
          if (!target.closest('button[data-line]')) e.currentTarget.setPointerCapture(e.pointerId)
          if (kind === 'table') {
            tile!.focus({ preventScroll: true })
            e.preventDefault()
          }
        }}
        onPointerMove={e => {
          const g = gesture.current
          if (!g || g.pointerId !== e.pointerId) return
          g.last = { x: e.clientX, y: e.clientY }
          if (!g.moved) {
            if (Math.hypot(g.last.x - g.startClient.x, g.last.y - g.startClient.y) < DRAG_THRESHOLD) return
            g.moved = true
            e.currentTarget.setPointerCapture(e.pointerId)
            if (g.kind !== 'pan') frame.current = requestAnimationFrame(autoScroll)
          }
          update(g)
        }}
        onPointerUp={e => {
          const g = gesture.current
          if (!g || g.pointerId !== e.pointerId) return
          g.last = { x: e.clientX, y: e.clientY }
          stop()
          if (!g.moved || locked) return
          if (g.kind === 'table') {
            const cell = cellAt(g.geometry, pointer(g))
            if (cell) onMove(g.tableId, cell.x, cell.y)
          } else if (g.kind === 'line') {
            const line = lineFromDrag(g.geometry, g.start, pointer(g))
            if (line) onAddLine(line)
          }
        }}
        onPointerCancel={stop}
        // Trên màn chạm nút vạch tự giữ con trỏ; mặt sàn giành lấy khi bắt đầu kéo thì sự kiện "mất" của NÚT nổi lên tới đây.
        // Chỉ dừng khi chính mặt sàn mất con trỏ.
        onLostPointerCapture={e => { if (e.target === e.currentTarget) stop() }}
        onKeyDown={e => {
          if (locked || tool !== 'move') return
          const delta = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key]
          const id = (e.target as HTMLElement).closest<HTMLElement>('[data-table-id]')?.dataset.tableId
          const table = tables.find(t => t.id === id)
          if (!delta || !table) return
          e.preventDefault()
          onMove(table.id, table.x + delta[0], table.y + delta[1])
          // Bàn đổi ô khiến React tạo lại nút; khôi phục tiêu điểm để bấm mũi tên liên tiếp.
          requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>(`[data-table-id="${table.id}"]`)?.focus())
        }}
      >
        <AreaLabels labels={labels} tracks={tracks} />
        {Array.from({ length: tracks.rows * tracks.cols }, (_, i) => {
          const x = i % tracks.cols, y = Math.floor(i / tracks.cols)
          const table = byCell.get(`${x},${y}`)
          return (
            <div
              key={`${x},${y}`}
              data-floor-cell={`${x},${y}`}
              style={cellStyle(x, y)}
              className={cn(
                'min-w-0 rounded-xl',
                !table && 'border border-dashed border-border-strong',
                drag?.kind === 'table' && samePoint(drag.over, { x, y }) && 'outline-2 outline-offset-1 outline-primary',
              )}
            >
              {table && (
                <ArrangeTile
                  table={table}
                  area={areaOf.get(table.id)!}
                  busy={occupied.has(table.id)}
                  tool={tool}
                  dragged={drag?.kind === 'table' && drag.id === table.id}
                />
              )}
            </div>
          )
        })}
        {tracks.lines.map(line => tool === 'line'
          ? <LineButton key={lineKey(line)} line={line} tracks={tracks} onRemove={byKeyboard => removeLine(line, byKeyboard)} />
          : <LineMark key={lineKey(line)} line={line} tracks={tracks} />)}
        {drag?.kind === 'line' && drag.line && <LineMark line={drag.line} tracks={tracks} preview />}
      </div>
    </div>
  )
}

/** Vạch bấm được để xoá: vùng bấm trọn khe 20px, nét vẽ vẫn 2px. */
function LineButton({ line, tracks, onRemove }: { line: FloorLine; tracks: CanvasTracks; onRemove: (byKeyboard: boolean) => void }) {
  const { dir, at, from, to } = line
  const [gapName, spanName] = dir === 'v' ? ['cột', 'hàng'] : ['hàng', 'cột']
  const label = `Xoá vạch ${dir === 'v' ? 'dọc' : 'ngang'} giữa ${gapName} ${at} và ${at + 1}, ${spanName} ${from + 1} đến ${to + 1}`
  return (
    <button
      type="button"
      data-line={lineKey(line)}
      aria-label={label}
      title="Bấm để xoá vạch"
      style={lineStyle(line, tracks)}
      // detail = 0: bấm bằng phím Enter / dấu cách.
      onClick={e => onRemove(e.detail === 0)}
      className="group z-10 flex cursor-pointer items-center justify-center rounded-md hover:bg-red-50 focus-visible:bg-red-50 focus-visible:outline-2 focus-visible:outline-red-600"
    >
      <LineStroke dir={dir} className="bg-slate-400 group-hover:bg-red-600 group-focus-visible:bg-red-600" />
    </button>
  )
}

function ArrangeTile({ table, area, busy, tool, dragged }: {
  table: AreaPlacedTable
  area: { areaId: string | null; name: string; color: string | null }
  busy: boolean
  tool: ArrangeTool
  dragged: boolean
}) {
  const mark = area.areaId !== null ? areaColorClasses(area.color) : NO_AREA_MARK
  const state = busy ? 'Có khách' : 'Trống'
  const place = `${table.table_number}, ${area.name}, cột ${table.x + 1}, hàng ${table.y + 1}, ${state.toLowerCase()}`
  return (
    <button
      type="button"
      data-table-id={table.id}
      data-busy={busy}
      // Đang kẻ vạch thì phím Tab chỉ dừng ở các vạch.
      tabIndex={tool === 'move' ? undefined : -1}
      aria-label={tool === 'move' ? `${place}. Dùng phím mũi tên để di chuyển.` : place}
      title={`${table.table_number} · ${area.name}`}
      className={cn(
        'flex h-full w-full flex-col overflow-hidden rounded-xl border px-1.5 py-[7px] text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary',
        busy ? STATUS_TONE_CLASSES[TABLE_STATE.serving.tone].badge : 'border-slate-300 bg-white',
        tool === 'move' ? 'cursor-move' : 'cursor-crosshair',
        dragged && 'opacity-50',
      )}
    >
      <span className="truncate text-[18px] leading-[22px] font-bold text-slate-900">{table.table_number}</span>
      <span className={cn('flex min-w-0 items-center gap-1 text-[12px] leading-4 font-medium tracking-tight', mark.text)}>
        <span className={cn('size-2 shrink-0 rounded-full', mark.dot)} aria-hidden />
        <span className="truncate">{area.name}</span>
      </span>
      <span className={cn('truncate text-[12px] leading-[18px]', busy ? 'font-bold' : 'text-muted')}>{state}</span>
    </button>
  )
}
