'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { BellRing, Phone, Printer, Trash2, Users, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getButtonClasses } from '@/components/ui/button-classes'
import { Banner, EmptyState } from '@/components/ui/feedback'
import { Tabs } from '@/components/ui/tabs'
import { STATUS_TONE_CLASSES, type StatusTone } from '@/components/ui/status'
import type { OpenTableSession } from '@/lib/actions/table-session'
import type { ServiceRequestRow } from '@/lib/actions/service-requests'
import type { ReservationRow } from '@/lib/actions/reservations'
import type { ReservationCustomerCallTask } from '@/lib/actions/reservation-customer-calls'
import { clock } from '@/lib/pos-timeline'
import { callerName, orderCallerLabel } from '@/lib/order-caller'
import { staleOrderLabel } from '@/lib/pos-offline-watch'
import { countByFilter, waitLabel, type WorkFilter, type WorkItem } from '@/lib/pos-work-queue'
import type { TrayAssignment } from '@/lib/tray-colors'
import { pendingVoid } from '@/lib/void-request'
import { phoneHref } from '../reservations/reservation-ui'
import { cn } from '@/lib/utils'

const dong = (n: number) => n.toLocaleString('vi-VN') + 'đ'

// Viền thẻ theo mức độ việc — bản Stitch P05.
const TONE_BORDER: Record<StatusTone, string> = {
  critical: 'border-red-200',
  warning: 'border-amber-200',
  success: 'border-emerald-200',
  info: 'border-blue-200',
  accent: 'border-orange-200',
  neutral: 'border-slate-200',
}

const REASON_LABEL = {
  conflict: 'Xung đột: bàn còn khách',
  late: 'Khách trễ',
  due: 'Đến giờ hẹn',
  pending: 'Chờ duyệt',
  change: 'Điều chỉnh',
  upcoming: 'Sắp đến',
} as const

export type WorkQueueHandlers = {
  onOpenSession: (sessionId: string) => void
  onOpenReservation: (reservationId: string) => void
  onConfirmOrder: (orderId: string) => void
  onRejectOrder: (orderId: string) => void
  /** Duyệt / không duyệt yêu cầu huỷ món; print = in phiếu huỷ sau khi duyệt. */
  onDecideVoid: (requestId: string, approve: boolean, print: boolean) => void
  onResolveRequest: (requestId: string) => void
  onConfirmReservation: (reservation: ReservationRow) => void
  onArriveReservation: (reservation: ReservationRow) => void
  onSnoozeReservation: (reservationId: string, minutes: 10 | 15 | 30) => void
  /** Mở hộp chọn món đặt trước. Không truyền (quán trả trước) = không có nút. */
  onPickReservationFood?: (reservationId: string) => void
  onResolveCustomerCall: (taskId: string, outcome: 'called' | 'unreachable') => void
}

export default function WorkQueue({
  items,
  filter,
  onFilter,
  now,
  reservationsEnabled,
  sessionsById,
  requestsById,
  reservationsById,
  customerCallsById,
  trayColors,
  reminderIds,
  preorderCounts,
  busy,
  requestBusyId,
  requestError,
  footer,
  handlers,
}: {
  items: WorkItem[]
  filter: WorkFilter
  onFilter: (filter: WorkFilter) => void
  now: number
  reservationsEnabled: boolean
  sessionsById: Map<string, OpenTableSession>
  requestsById: Map<string, ServiceRequestRow>
  reservationsById: Map<string, ReservationRow>
  customerCallsById: Map<string, ReservationCustomerCallTask>
  trayColors: Map<string, TrayAssignment>
  /** Đặt bàn đang đến lượt chuông nhắc — hiện nút hoãn +10/+15/+30. */
  reminderIds: Set<string>
  /** Số món đặt trước còn sống theo đặt bàn — hiện trên thẻ, và nút ghi "Sửa món" thay "Chọn món". */
  preorderCounts?: Map<string, number>
  busy: boolean
  requestBusyId: string | null
  requestError: string | null
  /** Khối phụ cuối danh sách (món đặt trước) — chỉ hiện ở Tất cả / Đặt bàn. */
  footer?: ReactNode
  handlers: WorkQueueHandlers
}) {
  const counts = countByFilter(items)
  const visible = filter === 'all' ? items : items.filter((i) => i.filter === filter)
  const sessionName = (s: OpenTableSession) => {
    const tray = trayColors.get(s.session_id)
    return tray ? `Mâm ${tray.index} · ${s.table_number}` : s.table_number
  }

  const tabs = [
    { value: 'all' as const, label: 'Tất cả', count: counts.all },
    { value: 'orders' as const, label: 'Lượt món', count: counts.orders },
    { value: 'calls' as const, label: 'Gọi NV', count: counts.calls },
    ...(reservationsEnabled ? [{ value: 'booking' as const, label: 'Đặt bàn', count: counts.booking }] : []),
  ]

  const card = (item: WorkItem, icon: ReactNode, title: ReactNode, meta: ReactNode, body: ReactNode, actions: ReactNode, extra?: ReactNode) => (
    <li
      key={item.key}
      className={cn('rounded-xl border-2 bg-white p-3', TONE_BORDER[item.tone])}
    >
      <div className="flex items-start gap-3">
        <span className={cn('mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border [&>svg]:size-4', STATUS_TONE_CLASSES[item.tone].badge)} aria-hidden>
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
            <p className="min-w-0 text-sm font-semibold text-foreground">{title}</p>
            <p className="shrink-0 text-[13px] text-muted tabular">{meta}</p>
          </div>
          {body}
        </div>
      </div>
      {extra}
      <div className="mt-3 flex flex-wrap gap-2">{actions}</div>
    </li>
  )

  const render = (item: WorkItem) => {
    if (item.kind === 'call') {
      const r = requestsById.get(item.requestId)
      if (!r) return null
      const s = item.sessionId ? sessionsById.get(item.sessionId) : undefined
      const title = (
        <>
          <span className="block text-sm font-semibold text-foreground">{s ? sessionName(s) : r.table_number} <span className="font-normal text-muted">· gọi nhân viên {r.ping_count} lần</span></span>
          <span className="mt-0.5 block text-[13px] font-semibold text-warning tabular">Chờ {waitLabel(item.since, now)}</span>
        </>
      )
      return (
        <li key={item.key} className={cn('flex items-center gap-2 rounded-xl border bg-white p-2 pl-0', TONE_BORDER[item.tone])}>
          {s
            ? <button type="button" aria-label={`Mở bill ${sessionName(s)}`} onClick={() => handlers.onOpenSession(s.session_id)} className="min-h-11 min-w-0 flex-1 cursor-pointer pl-3 text-left">{title}</button>
            : <div className="min-w-0 flex-1 pl-3">{title}</div>}
          <Button
            isLoading={requestBusyId === r.id}
            disabled={requestBusyId !== null && requestBusyId !== r.id}
            onClick={() => handlers.onResolveRequest(r.id)}
            className="shrink-0 border-emerald-700 bg-emerald-700 px-3 font-semibold whitespace-nowrap text-white hover:bg-emerald-800 hover:text-white"
          >
            Đã xử lý
          </Button>
        </li>
      )
    }

    if (item.kind === 'order') {
      const s = sessionsById.get(item.sessionId)
      const o = s?.orders.find((x) => x.id === item.orderId)
      if (!s || !o) return null
      const items = o.items.filter((i) => i.void_type !== 'cancelled')
      const staff = o.order_source === 'staff'
      return card(
        item,
        <BellRing />,
        <>{sessionName(s)} <span className="font-normal text-muted">· Lượt #{String(item.round).padStart(2, '0')}</span></>,
        staleOrderLabel(item.since, now) ?? `${clock(item.since)} · ${waitLabel(item.since, now)}`,
        <>
          <span className={cn('mt-1 inline-flex items-center gap-1 rounded px-1.5 text-[11px] leading-5 font-bold text-white', !callerName(o.created_by_name) && 'uppercase', staff ? 'bg-blue-600' : 'bg-orange-600')}>
            {orderCallerLabel(o.order_source, o.created_by_name)}
          </span>
          <ul className="mt-2 space-y-1 text-sm">
            {items.map((i) => (
              <li key={i.id} className="flex items-start justify-between gap-3">
                <span className="min-w-0 text-slate-900">
                  <b className="font-bold text-orange-600 tabular">{i.quantity}x</b> {i.name}
                  {i.toppings.length > 0 && <span className="block text-[12px] text-muted">+ {i.toppings.map((t) => t.name).join(', ')}</span>}
                </span>
                <span className="shrink-0 font-semibold text-slate-900 tabular">{dong((i.price + i.toppings.reduce((n, t) => n + t.price, 0)) * i.quantity)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 flex justify-between border-t border-slate-100 pt-2 text-sm font-bold text-slate-900">
            <span>Tổng lượt</span><span className="tabular">{dong(o.total_amount)}</span>
          </p>
        </>,
        <>
          <div className="grid w-full grid-cols-[1fr_auto] gap-2">
            <Button variant="primary" icon={<Printer />} disabled={busy} onClick={() => handlers.onConfirmOrder(o.id)} className="font-bold">Duyệt &amp; in bếp</Button>
            <Button icon={<X />} disabled={busy} onClick={() => handlers.onRejectOrder(o.id)} className="border-red-200 bg-red-50 font-semibold text-red-700 hover:bg-red-100 hover:text-red-800">Từ chối</Button>
          </div>
          <Button variant="ghost" onClick={() => handlers.onOpenSession(s.session_id)} className="w-full">Mở bill bàn này</Button>
        </>,
      )
    }

    if (item.kind === 'void') {
      const s = sessionsById.get(item.sessionId)
      const i = s?.orders.find((o) => o.id === item.orderId)?.items.find((x) => x.id === item.itemId)
      const v = i && pendingVoid(i)
      if (!s || !i || !v) return null
      const caller = callerName(v.requested_by_name)
      return card(
        item,
        <Trash2 />,
        <>{sessionName(s)} <span className="font-normal text-muted">· Xin huỷ món</span></>,
        `${clock(item.since)} · ${waitLabel(item.since, now)}`,
        <>
          <span className="mt-1 inline-flex items-center rounded bg-blue-600 px-1.5 text-[11px] leading-5 font-bold text-white">
            {caller ? `NV: ${caller}` : 'Nhân viên xin'}
          </span>
          <p className="mt-2 text-sm font-semibold text-slate-900 tabular [overflow-wrap:anywhere]">{i.name} ×{v.quantity} / {i.quantity}</p>
          {i.toppings.length > 0 && <p className="text-[12px] text-muted">+ {i.toppings.map((t) => t.name).join(', ')}</p>}
          <p className="mt-0.5 text-[13px] text-slate-700 [overflow-wrap:anywhere]">Lý do: {v.reason}</p>
        </>,
        <>
          <Button variant="primary" icon={<Printer />} disabled={busy} onClick={() => handlers.onDecideVoid(v.id, true, true)} className="w-full font-bold">Duyệt &amp; in phiếu huỷ</Button>
          <div className="grid w-full grid-cols-2 gap-2">
            <Button disabled={busy} onClick={() => handlers.onDecideVoid(v.id, true, false)} className="font-semibold">Duyệt</Button>
            <Button icon={<X />} disabled={busy} onClick={() => handlers.onDecideVoid(v.id, false, false)} className="border-red-200 bg-red-50 font-semibold text-red-700 hover:bg-red-100 hover:text-red-800">Không duyệt</Button>
          </div>
        </>,
      )
    }

    if (item.kind === 'reservation') {
      const r = reservationsById.get(item.reservationId)
      if (!r) return null
      return (
        <ReservationCard
          key={item.key}
          item={item}
          reservation={r}
          call={item.callTaskId ? customerCallsById.get(item.callTaskId) : undefined}
          dishCount={preorderCounts?.get(r.reservationId) ?? 0}
          snoozable={reminderIds.has(r.reservationId)}
          busy={busy}
          handlers={handlers}
        />
      )
    }

    const t = customerCallsById.get(item.taskId)
    if (!t) return null
    const href = phoneHref(t.customerPhone)
    return card(
      item,
      <Phone />,
      <>{t.customerName} <span className="font-normal text-muted">· {t.partySize} khách</span></>,
      `hẹn ${clock(new Date(t.arrivalAt).getTime())}`,
      <p className="mt-0.5 text-[13px] text-muted">Gọi nhắc khách trước giờ đến. Mở cuộc gọi không tự đánh dấu xong.</p>,
      <>
        {href ? <a href={href} className={getButtonClasses('primary')}><Phone className="size-4" aria-hidden />Gọi {t.customerPhone}</a> : <span className="self-center text-[13px] text-critical">Số điện thoại không hợp lệ</span>}
        <Button disabled={busy} onClick={() => handlers.onResolveCustomerCall(t.taskId, 'called')}>Đã gọi</Button>
        <Button variant="ghost" disabled={busy} onClick={() => handlers.onResolveCustomerCall(t.taskId, 'unreachable')}>Chưa liên hệ được</Button>
      </>,
    )
  }

  const emptyText: Record<WorkFilter, string> = {
    all: 'Không có việc nào đang chờ. Bấm một thanh trên Timeline để mở bill.',
    orders: 'Không có lượt món nào chờ duyệt.',
    calls: 'Không có bàn nào đang gọi nhân viên.',
    booking: 'Không có đặt bàn nào cần xử lý trong giờ tới.',
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-border px-4 py-2">
        <Tabs label="Lọc việc" value={filter} onValueChange={onFilter} items={tabs} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        {requestError && <Banner tone="error" title="Không tải được yêu cầu gọi nhân viên" className="mb-3">{requestError}</Banner>}
        {visible.length === 0 ? (
          <EmptyState className="py-6">
            <Users className="mx-auto mb-2 size-6 text-muted" aria-hidden />
            {emptyText[filter]}
          </EmptyState>
        ) : (
          <ul className="space-y-2">{visible.map(render)}</ul>
        )}
        {(filter === 'all' || filter === 'booking') && footer}
      </div>
    </div>
  )
}

/** Chữ màu theo mức gấp, dùng trong dòng trạng thái của thẻ đặt bàn. */
const TONE_TEXT: Record<StatusTone, string> = {
  critical: 'text-critical',
  warning: 'text-warning',
  success: 'text-success',
  info: 'text-info',
  accent: 'text-accent',
  neutral: 'text-muted',
}

/** Khách sắp đến trong ngần này phút thì nút "Khách đã đến" tô đặc. */
const SOON_MINUTES = 30

/**
 * Thẻ đặt bàn: bình thường hai dòng + nút chính, để quán đông vẫn thấy hết khách sắp đến. Bấm vào chữ mới hiện gọi nhắc,
 * món, chi tiết, hoãn nhắc.
 */
export function ReservationCard({ item, reservation: r, call, dishCount, snoozable, busy, handlers, defaultOpen = false }: {
  item: Extract<WorkItem, { kind: 'reservation' }>
  reservation: ReservationRow
  call?: ReservationCustomerCallTask
  dishCount: number
  snoozable: boolean
  busy: boolean
  handlers: WorkQueueHandlers
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const callHref = call ? phoneHref(call.customerPhone) : null
  const canPickFood = r.status === 'confirmed' && !!handlers.onPickReservationFood
  const reasonLabel = item.reason === 'late' ? `Trễ ${item.minutes} phút` : item.reason === 'upcoming' ? `Còn ${-item.minutes} phút` : REASON_LABEL[item.reason]
  const urgent = item.reason !== 'upcoming' || -item.minutes <= SOON_MINUTES
  const mainClass = cn('shrink-0 px-3 font-semibold whitespace-nowrap', !urgent && 'border border-primary bg-surface text-primary hover:bg-primary-light')
  return (
    <li className={cn('rounded-xl border bg-white', item.tone === 'critical' ? 'border-red-300' : 'border-border')}>
      <div className="flex items-center gap-2 p-2 pl-0">
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="min-h-11 min-w-0 flex-1 cursor-pointer pl-3 text-left">
          <span className="block text-sm font-semibold text-foreground [overflow-wrap:anywhere] tabular">
            {clock(new Date(r.arrivalAt).getTime())} · {r.customerName} <span className="font-normal text-muted">· {r.partySize} khách</span>
          </span>
          <span className="mt-0.5 block text-[13px] text-muted">
            <b className="font-semibold text-foreground">{r.tableNumbers.length ? r.tableNumbers.join(', ') : 'Chưa xếp bàn'}</b>
            {' · '}<span className={cn('font-semibold', TONE_TEXT[urgent ? item.tone : 'neutral'])}>{reasonLabel}</span>
            {canPickFood && ` · ${dishCount ? `${dishCount} món` : 'chưa chọn món'}`}
            {call && <span className="font-semibold text-info"> · cần gọi nhắc</span>}
          </span>
        </button>
        {r.status === 'pending' && <Button variant="primary" disabled={busy} onClick={() => handlers.onConfirmReservation(r)} className={mainClass}>Xác nhận</Button>}
        {r.status === 'confirmed' && <Button variant="primary" disabled={busy} onClick={() => handlers.onArriveReservation(r)} className={mainClass}>Khách đã đến</Button>}
        {r.status === 'change_requested' && <Link href="/admin/reservations" className={cn(getButtonClasses('primary'), mainClass)}>Xử lý</Link>}
      </div>
      {open && (
        <div className="space-y-2 border-t border-border p-3">
          {item.reason === 'conflict' && (
            <p className="rounded-lg border border-critical-border bg-critical-bg px-3 py-2 text-[13px] text-critical">Bàn giữ cho khách này vẫn còn khách khác ngồi.</p>
          )}
          {call && (
            <>
              <p className="flex items-center justify-between gap-2 text-[13px]">
                <span className="flex items-center gap-1.5 font-semibold text-info"><Phone className="size-3.5" aria-hidden />Gọi nhắc khách</span>
                {callHref
                  ? <a href={callHref} className="font-semibold text-foreground tabular underline-offset-4 hover:underline">{call.customerPhone}</a>
                  : <span className="text-critical">Số không hợp lệ</span>}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button disabled={busy} onClick={() => handlers.onResolveCustomerCall(call.taskId, 'called')} className="px-2 text-[13px] whitespace-nowrap">Đã gọi</Button>
                <Button disabled={busy} onClick={() => handlers.onResolveCustomerCall(call.taskId, 'unreachable')} className="px-2 text-[13px] whitespace-nowrap">Không gọi được</Button>
              </div>
            </>
          )}
          <div className={cn('grid gap-2', canPickFood && 'grid-cols-2')}>
            {canPickFood && (
              <Button disabled={busy} onClick={() => handlers.onPickReservationFood?.(r.reservationId)} className="px-2 text-[13px] whitespace-nowrap">{dishCount ? 'Sửa món' : 'Chọn món'}</Button>
            )}
            <Button onClick={() => handlers.onOpenReservation(r.reservationId)} className="px-2 text-[13px] whitespace-nowrap">Chi tiết</Button>
          </div>
          {snoozable && (
            <div className="grid grid-cols-[auto_1fr_1fr_1fr] items-center gap-1.5 text-[13px] text-muted">
              <span>Hoãn nhắc</span>
              {([10, 15, 30] as const).map((m) => (
                <Button key={m} disabled={busy} onClick={() => handlers.onSnoozeReservation(r.reservationId, m)} className="px-2 text-[13px] whitespace-nowrap tabular">+{m} phút</Button>
              ))}
            </div>
          )}
        </div>
      )}
    </li>
  )
}
