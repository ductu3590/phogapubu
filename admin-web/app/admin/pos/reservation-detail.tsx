'use client'

import { useState } from 'react'
import Link from 'next/link'
import { CalendarDays, Phone, Printer, UtensilsCrossed, X } from 'lucide-react'
import { TableStateBadge } from '@/components/ui/badge'
import { Button, IconButton } from '@/components/ui/button'
import { Field, Textarea } from '@/components/ui/field'
import type { ReservationRow } from '@/lib/actions/reservations'
import type { ReservationPreorderRow } from '@/lib/actions/reservation-preorders'
import { snapshotLineTotal } from '@/lib/reservation-preorder-draft'
import { clock, type TimelineBar } from '@/lib/pos-timeline'
import type { ReservationActionKind } from '@/lib/table-action'
import { ReservationTableActions } from './table-actions'
import { phoneHref } from '../reservations/reservation-ui'

const dong = (n: number) => n.toLocaleString('vi-VN') + 'đ'

// "Tiếp nhận khách" (bản Stitch P02): bấm thanh đặt bàn trên Timeline → panel này ở cột phải.
// Chỉ gọi lại các hàm đặt bàn đang chạy (xác nhận & chọn bàn, khách đã đến, hoãn nhắc, báo vắng, huỷ).
// Đổi bàn của khách hẹn hôm nay làm ngay trên Sơ đồ (mục Đổi chỗ); đổi giờ hoặc khách ngày khác vẫn ở trang Đặt bàn.
export default function ReservationDetail({
  reservation,
  bar,
  preorder,
  busy,
  canSnooze,
  onClose,
  onConfirm,
  onArrive,
  onSnooze,
  onNoShow,
  onCancel,
  onPrintPreorder,
  onPickFood,
  tableActionBlocked,
  onTableAction,
  walkInTables = [],
  onWalkIn,
}: {
  reservation: ReservationRow
  bar: TimelineBar | undefined
  preorder: ReservationPreorderRow | undefined
  busy: boolean
  /** Đã quá giờ hẹn — hoãn chuông nhắc mới có nghĩa. */
  canSnooze: boolean
  onClose: () => void
  onConfirm: (reservation: ReservationRow) => void
  onArrive: (reservation: ReservationRow) => void
  onSnooze: (reservationId: string, minutes: 10 | 15 | 30) => void
  onNoShow: (reservation: ReservationRow) => void
  onCancel: (reservation: ReservationRow, reason: string) => void
  /** In phiếu món đặt trước (chưa duyệt thì duyệt rồi in) — dùng lại đúng luồng của khối Món đặt trước. */
  onPrintPreorder?: (row: ReservationPreorderRow, reason?: string) => Promise<{ ok: boolean }>
  /** Mở hộp chọn món đặt trước (chỉ quán trả sau mới truyền). */
  onPickFood?: (reservationId: string) => void
  /** Vì sao chưa đổi chỗ được (null = được). */
  tableActionBlocked: Record<ReservationActionKind, string | null>
  /** Bắt đầu chuyển bàn / đổi bàn với khách khác. Không truyền = khách không thuộc diện đổi trên sơ đồ (vd hẹn ngày khác). */
  onTableAction?: (kind: ReservationActionKind, reservationId: string) => void
  /** Bàn của khách này còn nhận được khách lẻ trước giờ hẹn (walkInTableIds). */
  walkInTables?: { id: string; number: string }[]
  onWalkIn?: (tableId: string) => void
}) {
  const r = reservation
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const statusLabel = bar?.conflict ? 'Xung đột: bàn còn khách' : bar?.lateMinutes ? `Trễ ${bar.lateMinutes} phút` : r.status === 'confirmed' ? 'Đã đặt' : r.status === 'change_requested' ? 'Điều chỉnh' : 'Chờ duyệt'
  const href = phoneHref(r.customerPhone)
  const items = preorder?.currentSnapshot?.items ?? []
  const pickFood = r.status === 'confirmed' ? onPickFood : undefined
  // Đã in bản trước rồi mới sửa món → phiếu điều chỉnh, không hỏi lý do như in lại.
  const printed = !!preorder && preorder.releasedRevision > 0 && !preorder.needsPrint
  const printLabel = !printed ? 'Duyệt & in 2 liên' : preorder.needsReview ? 'Duyệt & in phiếu điều chỉnh' : 'In lại phiếu'

  const printPreorder = async () => {
    if (!preorder || !onPrintPreorder) return
    const reason = printed && !preorder.needsReview ? prompt('Lý do in lại phiếu') ?? undefined : undefined
    await onPrintPreorder(preorder, reason)
  }

  return (
    <aside
      aria-label="Tiếp nhận khách"
      className="fixed inset-x-0 bottom-0 z-40 flex max-h-[85dvh] flex-col overflow-hidden rounded-t-2xl border-t border-border bg-surface shadow-modal xl:static xl:max-h-none xl:w-[400px] xl:shrink-0 xl:rounded-none xl:border-t-0 xl:border-l xl:shadow-none"
    >
      <header className="flex shrink-0 items-start gap-2.5 bg-slate-900 px-3 py-3 text-white">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-orange-600 [&>svg]:size-5" aria-hidden><CalendarDays /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold tracking-wide text-slate-400 uppercase">Tiếp nhận khách đặt bàn</p>
          <h2 className="truncate text-base font-bold text-white">{r.customerName}</h2>
          <p className="text-[13px] text-slate-300 tabular">Hẹn {clock(new Date(r.arrivalAt).getTime())} · {r.partySize} khách</p>
        </div>
        <IconButton icon={<X />} label="Đóng" onClick={onClose} className="shrink-0 text-slate-300 hover:bg-white/10 hover:text-white" />
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 text-sm">
        {bar && <TableStateBadge state={bar.state} label={statusLabel} />}

        <dl className="grid grid-cols-[96px_1fr] gap-x-3 gap-y-2">
          <dt className="text-muted">Bàn</dt>
          <dd className="font-medium text-foreground">{r.tableNumbers.length ? r.tableNumbers.join(', ') : 'Chưa xếp bàn'}</dd>
          <dt className="text-muted">Điện thoại</dt>
          <dd>
            {href ? (
              <a href={href} className="inline-flex items-center gap-1.5 font-medium text-foreground underline-offset-4 hover:underline">
                <Phone className="size-3.5" aria-hidden />{r.customerPhone}
              </a>
            ) : <span className="text-foreground">{r.customerPhone}</span>}
          </dd>
          {r.note ? (<><dt className="text-muted">Ghi chú</dt><dd className="text-foreground">{r.note}</dd></>) : null}
          {r.status === 'change_requested' && r.requestedArrivalAt ? (
            <><dt className="text-muted">Điều chỉnh</dt><dd className="text-foreground tabular">{clock(new Date(r.requestedArrivalAt).getTime())}{r.requestedPartySize ? ` · ${r.requestedPartySize} khách` : ''}{r.changeNote ? ` · ${r.changeNote}` : ''}</dd></>
          ) : null}
        </dl>

        {bar?.conflict && (
          <p className="rounded-lg border border-critical-border bg-critical-bg px-3 py-2 text-critical">
            Bàn giữ cho khách này vẫn còn khách khác ngồi. Mời khách cũ thanh toán, hoặc chuyển khách này sang bàn khác.
          </p>
        )}

        {items.length > 0 && (
          <section className="rounded-xl border border-border p-3" aria-label="Món đặt trước">
            <p className="flex items-center gap-2 font-semibold text-foreground">
              <UtensilsCrossed className="size-4 text-muted" aria-hidden />Món đặt trước
            </p>
            <ul className="mt-2 space-y-1.5">
              {items.map((i, index) => (
                <li key={index} className="flex justify-between gap-3">
                  <span className="min-w-0">
                    <b className="font-semibold tabular">{i.quantity}×</b> {i.name}
                    {i.toppings?.length ? <span className="block text-[13px] text-muted">+ {i.toppings.map((t) => t.name).join(', ')}</span> : null}
                    {i.note ? <span className="block text-[13px] text-muted">Ghi chú: {i.note}</span> : null}
                  </span>
                  <span className="shrink-0 tabular">{dong(snapshotLineTotal(i))}</span>
                </li>
              ))}
            </ul>
            {preorder!.currentSnapshot.note ? <p className="mt-2 text-[13px] text-muted">Ghi chú chung: {preorder!.currentSnapshot.note}</p> : null}
            <p className="mt-2 flex justify-between border-t border-border pt-2 font-bold text-foreground">
              <span>Tạm tính</span><span className="tabular">{dong(preorder!.totalAmount)}</span>
            </p>
            {(pickFood || onPrintPreorder) && (
              <div className="mt-2 flex flex-wrap justify-end gap-2">
                {pickFood && <Button disabled={busy} onClick={() => pickFood(r.reservationId)} className="min-h-9 md:min-h-9">Thêm / sửa món</Button>}
                {onPrintPreorder && <Button icon={<Printer />} disabled={busy} onClick={() => void printPreorder()} className="min-h-9 md:min-h-9">{printLabel}</Button>}
              </div>
            )}
          </section>
        )}

        {onTableAction && <ReservationTableActions blocked={tableActionBlocked} busy={busy} onStart={(kind) => onTableAction(kind, r.reservationId)} />}

        {onWalkIn && walkInTables.length > 0 && (
          <section aria-label="Mở bàn cho khách khác">
            <p className="font-semibold text-foreground">Mở bàn cho khách khác</p>
            <p className="mt-1 text-[13px] text-muted">
              {r.customerName} đến lúc {clock(new Date(r.arrivalAt).getTime())}. Khách lẻ ngồi trước được, nhớ báo khách trả bàn trước giờ đó.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {walkInTables.map((t) => (
                <Button key={t.id} disabled={busy} onClick={() => onWalkIn(t.id)} className="min-h-11">Mở {t.number} cho khách khác</Button>
              ))}
            </div>
          </section>
        )}

        {r.status === 'confirmed' && canSnooze && (
          <section aria-label="Khách đến trễ">
            <p className="font-medium text-foreground">Khách đến trễ — hoãn chuông nhắc</p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {([10, 15, 30] as const).map((m) => (
                <Button key={m} disabled={busy} onClick={() => onSnooze(r.reservationId, m)} className="min-h-9 px-2 whitespace-nowrap tabular md:min-h-9">+{m} phút</Button>
              ))}
            </div>
          </section>
        )}

        {cancelling && (
          <section className="rounded-xl border border-critical-border bg-critical-bg p-3" aria-label="Huỷ đặt bàn">
            <Field label="Lý do huỷ" htmlFor="pos-cancel-reason" hint="Ghi vào lịch sử đặt bàn">
              <Textarea id="pos-cancel-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Button disabled={busy} onClick={() => { setCancelling(false); setReason('') }}>Không huỷ</Button>
              <Button variant="danger" disabled={busy || !reason.trim()} onClick={() => onCancel(r, reason.trim())}>Huỷ đặt bàn</Button>
            </div>
          </section>
        )}
      </div>

      <footer className="flex shrink-0 flex-col gap-2 border-t border-border px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {r.status === 'pending' && (
          <Button variant="primary" size="touch" disabled={busy} onClick={() => onConfirm(r)}>Xác nhận &amp; chọn bàn</Button>
        )}
        {pickFood && items.length === 0 && (
          <Button size="touch" icon={<UtensilsCrossed />} disabled={busy} onClick={() => pickFood(r.reservationId)}>Chọn món</Button>
        )}
        {r.status === 'confirmed' && (
          <Button variant="primary" size="touch" isLoading={busy} onClick={() => onArrive(r)}>Khách đã đến · mở mâm</Button>
        )}
        {r.status === 'change_requested' && (
          <Link href="/admin/reservations" className="text-center text-sm font-semibold text-primary underline-offset-4 hover:underline">Duyệt điều chỉnh ở trang Đặt bàn</Link>
        )}
        {!cancelling && (r.status === 'confirmed' || r.status === 'pending' || r.status === 'change_requested') && (
          <div className="grid grid-cols-2 gap-2">
            {r.status === 'confirmed' ? (
              <Button disabled={busy} onClick={() => onNoShow(r)}>Khách không đến</Button>
            ) : <span />}
            <Button variant="ghost" disabled={busy} onClick={() => setCancelling(true)} className="text-danger hover:bg-danger-bg hover:text-danger">Huỷ đặt bàn</Button>
          </div>
        )}
        <Link href="/admin/reservations" className="text-center text-[13px] font-medium text-foreground underline-offset-4 hover:underline">
          Đổi giờ / đổi bàn ở trang Đặt bàn
        </Link>
      </footer>
    </aside>
  )
}
