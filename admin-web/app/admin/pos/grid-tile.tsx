// Một ô bàn trên tab "Sơ đồ" của POS. Thuần trình bày: nội dung do gridTileView tính, hành động bấm do cha quyết.

import { BellRing, Check, Clock, StickyNote } from 'lucide-react'
import { STATUS_TONE_CLASSES, TABLE_STATE, type TableVisualState } from '@/components/ui/status'
import type { GridTileView } from '@/lib/pos-grid-tile'
import { guestLabel } from '@/lib/session-guest'
import type { TrayAssignment } from '@/lib/tray-colors'
import { cn } from '@/lib/utils'

const dong = (n: number) => n.toLocaleString('vi-VN') + 'đ'

// Ô hẹp dưới 140px (trên màn quầy: 11 cột ~117px, 12 cột ~106px): viết ngắn để tiền, giờ đặt và số lượt chờ duyệt không bị cắt.
// ⚠️ Container query đo phần RUỘT của ô: 140 − lề 16 − viền 2 = 122px. Class phải nguyên vẹn, không ghép động.
const WIDE_ONLY = '@max-[122px]:hidden'
const NARROW_ONLY = 'hidden @max-[122px]:inline'

// Chữ trạng thái trên ô hẹp hoặc cạnh nhãn "Gọi NV" (aria-label vẫn đọc chữ đủ). "Đã đặt" còn đồng hồ + giờ, xem shortText.
const SHORT_LABEL: Partial<Record<TableVisualState, string>> = { serving: 'Phục vụ', pending: 'Duyệt', late: 'Trễ' }

// Chữ "Gọi NV" chỉ hiện khi ruột ô đủ chỗ cho cả nó lẫn chữ trạng thái viết ngắn (ô từ ~162px); hẹp hơn còn mỗi chuông.
const CALL_TEXT = '@max-[144px]:hidden'

// Dải 22px nằm tuyệt đối ở đỉnh ô, gạch mảnh xám bên dưới.
const BAND = 'absolute inset-x-0 top-0 flex h-[22px] items-center border-b border-b-slate-100 px-2'

/** Vai của ô khi đang chuyển / thêm / nhập / đổi bàn: bấm được, không bấm được, bàn đang thao tác, bàn đã chọn. */
export type TilePick = { state: 'ok' | 'off' | 'from' | 'chosen'; label?: string }

const PICK_CLASS: Record<TilePick['state'], string> = {
  ok: 'cursor-pointer outline-2 -outline-offset-2 outline-orange-500 outline-dashed hover:brightness-95',
  off: 'cursor-not-allowed opacity-35',
  from: 'cursor-default outline-[3px] -outline-offset-1 outline-slate-900',
  chosen: 'cursor-pointer outline-[3px] -outline-offset-1 outline-orange-600',
}
// Nhãn chữ chỉ hiện khi ô đủ rộng cho cả tên bàn; hẹp hơn thì còn viền (bàn đã chọn thêm dấu tích).
const PICK_TEXT = '@max-[184px]:hidden'

// title riêng: ở dải tên khu, rê vào biểu tượng phải thấy ghi chú chứ không phải tên khu.
function NoteIcon({ note }: { note: string }) {
  return <span title={note} className="ml-auto shrink-0"><StickyNote className="size-3.5 text-slate-700" /></span>
}

export default function GridTile({
  tableId,
  name,
  band,
  areaName,
  areaMark,
  view,
  tray,
  selected,
  picked,
  reservationSelected,
  disabledReason,
  selectMode,
  pick = null,
  onClick,
}: {
  tableId: string
  name: string
  /** Dải đỉnh ô: tên khu (lưới xếp liền) hoặc tên khách (vẽ theo làn, tên khu đã có ở nhãn bên trái). */
  band: 'area' | 'guest'
  areaName: string
  areaMark: { dot: string; text: string }
  view: GridTileView
  tray: TrayAssignment | undefined
  selected: boolean
  picked: boolean
  reservationSelected: boolean
  disabledReason: string | null
  selectMode: boolean
  /** Có giá trị = đang thao tác bàn: thay cho viền chọn / khoá ô bình thường. */
  pick?: TilePick | null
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
  const stateText = view.pending === 0 && !hasSession && view.heldAt ? `Đặt ${view.heldAt}` : label
  const callingBadge = view.calling && !callingIconOnly
  const shortText = band === 'guest' ? (SHORT_LABEL[view.visual] ?? view.heldAt) : null
  const statusText = view.pending > 0 ? `${label} · ${view.pending}` : stateText
  const { guest, note } = view
  const guestText = guest ? guestLabel(guest) : null
  // Tên khách đã nằm ở dải đỉnh ô thì các dòng dưới như bàn không có tên khách.
  const guestInBody = band === 'area' ? guest : null
  // Tiền không bao giờ cắt đuôi; ô hẹp mà tới chục triệu ("12.500.000đ") thì 13px mới vừa.
  const money = dong(view.money ?? 0)
  // ⚠️ leading-* phải đứng SAU moneyClass: twMerge bỏ leading-* đứng trước text-[…].
  const moneyClass = cn(
    'shrink-0 whitespace-nowrap text-[17px] font-bold text-slate-900 tabular',
    money.length > 10 ? '@max-[122px]:text-[13px]' : '@max-[122px]:text-[15px]',
  )

  return (
    <button
      type="button"
      data-table-id={tableId}
      data-visual-state={view.visual}
      disabled={pick ? pick.state === 'off' || pick.state === 'from' : disabledReason !== null}
      aria-pressed={pick ? (pick.state === 'ok' || pick.state === 'chosen' ? pick.state === 'chosen' : undefined) : selectMode && disabledReason === null ? picked : undefined}
      aria-label={
        disabledReason && !pick
          ? `${name}: ${disabledReason}`
          : `${name}: ${statusText}${guestText ? `, ${guestText}` : ''}${view.calling ? ', đang gọi nhân viên' : ''}${note ? `, ghi chú: ${note}` : ''}${pick?.label ? `, ${pick.label.toLowerCase()}` : ''}`
      }
      title={disabledReason ?? (guestText || note ? [name, statusText, guestText, note && `Ghi chú: ${note}`].filter(Boolean).join(' · ') : name)}
      onClick={onClick}
      className={cn(
        // 120px = viền 2 + pt 26 (dải khu 22 nằm trong) + 4 dòng 78 (tên 22 · tiền 20 · giờ ngồi 18 · nhãn 18) + pb 6 = 112,
        // dư 8px. Dải tên khu + bàn có tên khách: dòng 2 = tên + số khách, giờ ngồi lên cạnh tên bàn, tiền xuống dòng 3. Không cao hơn: 1920×1080 có cột phải thì 6 hàng × 120 vừa khít 43 bàn (128px hụt ~32px, Playwright đo).
        // Dải nằm tuyệt đối ở đỉnh (ô overflow-hidden nên dải ăn sát mép bo); nội dung chừa pt-[26px] bên dưới dải.
        '@container relative flex h-[120px] w-full flex-col justify-between overflow-hidden rounded-xl border px-2 pt-[26px] pb-1.5 text-left transition-colors',
        nen,
        tray?.color.bar,
        pick ? cn('transition-none', PICK_CLASS[pick.state]) : [vien, disabledReason ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:brightness-95'],
      )}
    >
      {/* aria-hidden vì aria-label của nút đã đủ. Tên dài thì cắt; biểu tượng ghi chú luôn ở góc phải dải. */}
      {band === 'area' ? (
        // Dải tên khu (phương án B, anh Tú 2026-11-17): KHÔNG nền màu — chấm màu khu + tên khu chữ màu, gạch mảnh xám,
        // để màu trạng thái của ô nổi lên.
        <span aria-hidden="true" title={areaName} data-band="area" className={cn(BAND, 'gap-1.5 text-[12px] font-semibold', areaMark.text)}>
          <span className={cn('size-2 shrink-0 rounded-full', areaMark.dot)} />
          <span className="truncate">{areaName}</span>
          {note && <NoteIcon note={note} />}
        </span>
      ) : (
        // Không đặt title riêng: rê chuột vào dải phải thấy title của nút (tên đủ + ghi chú).
        <span aria-hidden="true" data-band="guest" className={cn(BAND, 'gap-1 text-[13px] font-semibold text-slate-900')}>
          {guest && <span className="truncate">{guest.name}</span>}
          {guest?.count && (
            <span className="shrink-0 text-[12px] font-medium tabular">
              <span className={WIDE_ONLY}>{`· ${guest.count} khách`}</span>
              <span className={NARROW_ONLY}>{`(${guest.count}K)`}</span>
            </span>
          )}
          {note && <NoteIcon note={note} />}
        </span>
      )}
      {view.pending > 0 && (
        // Chấm nháy chờ duyệt nằm dưới dải, không đè chữ trên dải. Ô hẹp có chuông gọi NV thì nhường chỗ cho tên bàn.
        <span className={cn('absolute top-[32px] right-2 flex size-2.5', callingIconOnly && WIDE_ONLY)} aria-hidden>
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-amber-400 opacity-75 motion-reduce:animate-none" />
          <span className="relative inline-flex size-2.5 rounded-full bg-amber-500" />
        </span>
      )}
      <span className="min-w-0">
        <span className={cn('flex min-w-0 items-center gap-1', view.pending > 0 && 'pr-3', callingIconOnly && '@max-[122px]:gap-0 @max-[122px]:pr-0')}>
          <span className={cn('min-w-0 flex-1 truncate text-[18px] leading-[22px] font-bold', hasSession ? 'text-slate-900' : 'text-slate-600')}>{name}</span>
          {pick?.label && (
            <span className={cn(
              'inline-flex shrink-0 items-center gap-1 rounded-full px-2 text-[12px] leading-5 font-bold text-white',
              pick.state === 'chosen' ? 'bg-orange-600 @max-[184px]:size-5 @max-[184px]:justify-center @max-[184px]:px-0' : cn('bg-slate-900', PICK_TEXT),
            )}>
              {pick.state === 'chosen' && <Check className="size-3" strokeWidth={3} aria-hidden />}
              <span className={PICK_TEXT}>{pick.label}</span>
            </span>
          )}
          {callingIconOnly && (
            <span
              role="img"
              aria-label="Đang gọi nhân viên"
              title="Đang gọi nhân viên"
              className={cn('inline-flex size-5 shrink-0 items-center justify-center rounded border @max-[122px]:size-4', STATUS_TONE_CLASSES.critical.solid)}
            >
              <BellRing className="size-3" aria-hidden />
            </span>
          )}
          {hasSession && guestInBody && <span className="shrink-0 text-[14px] text-muted tabular">{view.seated}</span>}
        </span>
        {guestInBody ? (
          // Khách đặt giữ nguyên chỗ từ lúc "Đã đặt" sang "Đang phục vụ". Tên dài thì cắt tên, số khách luôn còn.
          <span className="flex min-w-0 items-baseline gap-1 text-[15px] leading-5 font-semibold text-slate-900">
            <span className="truncate">{guestInBody.name}</span>
            {guestInBody.count && <span className="shrink-0 text-[14px] font-medium tabular">· {guestInBody.count} khách</span>}
          </span>
        ) : hasSession ? (
          <span className={cn(moneyClass, 'block leading-5')}>{money}</span>
        ) : null}
      </span>
      <span className="min-w-0">
        {hasSession ? (
          <span
            className={cn(
              'flex items-center justify-between gap-1 text-[14px] leading-[18px] text-muted tabular',
              // "10g12" + "Mâm 12" ở ô hẹp: 12px mới đủ cả hai.
              view.trayIndex !== null && '@max-[122px]:text-[12px]',
            )}
          >
            {guestInBody
              ? <span className={moneyClass}>{money}</span>
              : <span className="truncate">{view.seated}</span>}
            {view.trayIndex !== null && (
              <span className={cn('font-medium', guestInBody ? 'truncate' : 'shrink-0', tray ? tray.color.label : '')}>{`Mâm ${view.trayIndex}`}</span>
            )}
          </span>
        ) : null}
        <span className="flex items-center gap-1 @max-[122px]:gap-0.5">
          <span className={cn('inline-flex min-w-0 items-center gap-1 rounded-md border px-1 text-[14px] leading-[18px] font-bold', STATUS_TONE_CLASSES[tone].solid)}>
            {view.visual === 'booked' && <Clock className="size-3.5 shrink-0" aria-hidden />}
            {/* Hẹp thì cắt chữ trạng thái, số lượt chờ duyệt luôn còn đủ. */}
            <span className="flex min-w-0">
              <span className="truncate">
                {!shortText
                  ? stateText
                  : callingBadge
                    ? shortText
                    : <><span className={WIDE_ONLY}>{stateText}</span><span className={NARROW_ONLY}>{shortText}</span></>}
              </span>
              {view.pending > 0 && <span className="shrink-0 whitespace-pre tabular">{` · ${view.pending}`}</span>}
            </span>
          </span>
          {callingBadge && (
            <span className={cn('inline-flex h-5 shrink-0 items-center gap-0.5 rounded-md border px-1 text-[14px] leading-[18px] font-bold @max-[122px]:px-0', STATUS_TONE_CLASSES.critical.solid)}>
              <BellRing className="size-3" aria-hidden />
              {band === 'guest' ? <span className={CALL_TEXT}>Gọi NV</span> : 'Gọi NV'}
            </span>
          )}
        </span>
      </span>
    </button>
  )
}
