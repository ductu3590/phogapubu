'use client'

import { ZoomIn, ZoomOut } from 'lucide-react'
import { ZOOM_DEFAULT, ZOOM_MAX, ZOOM_MIN, ZOOM_STEP } from '@/lib/floor-zoom'

const button =
  'grid h-9 min-w-9 cursor-pointer place-items-center text-foreground transition-colors hover:bg-item-hover disabled:cursor-not-allowed disabled:opacity-40'

/** Nút thu phóng ở góc trên bên phải tab Sơ đồ. Bấm số phần trăm để về 100%. */
export default function FloorZoomControls({ zoom, onZoom }: { zoom: number; onZoom: (zoom: number) => void }) {
  return (
    <div role="group" aria-label="Thu phóng sơ đồ" className="flex shrink-0 divide-x divide-border-strong overflow-hidden rounded-lg border border-border-strong bg-surface">
      <button type="button" aria-label="Thu nhỏ sơ đồ" title="Thu nhỏ" disabled={zoom <= ZOOM_MIN} onClick={() => onZoom(zoom - ZOOM_STEP)} className={button}>
        <ZoomOut className="size-[18px]" aria-hidden />
      </button>
      <button type="button" aria-label={`Đang ${zoom}%, bấm để về ${ZOOM_DEFAULT}%`} title="Về cỡ 100%" onClick={() => onZoom(ZOOM_DEFAULT)} className={`${button} w-13 text-[13px] font-semibold tabular`}>
        {zoom}%
      </button>
      <button type="button" aria-label="Phóng to sơ đồ" title="Phóng to" disabled={zoom >= ZOOM_MAX} onClick={() => onZoom(zoom + ZOOM_STEP)} className={button}>
        <ZoomIn className="size-[18px]" aria-hidden />
      </button>
    </div>
  )
}
