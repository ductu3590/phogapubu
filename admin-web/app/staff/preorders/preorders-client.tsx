'use client'

import { useState } from 'react'
import { Banner, EmptyState } from '@/components/ui/feedback'
import {
  arrivalCountdown, arrivalTime, gatherDishes, itemExtras, KITCHEN_LABEL, placeLabel, tablesLabel, type StaffPreorder,
} from '@/lib/staff-preorders'
import { cn } from '@/lib/utils'
import { useStaffPreorders } from '../preorders-provider'

const COUNTDOWN_TONE = { late: 'text-critical', soon: 'text-warning', later: 'text-muted' } as const

type View = 'tables' | 'dishes'

/** Khách đặt hôm nay, xem trước khi khách đến để chuẩn bị nước chấm, đồ kèm. Chỉ xem, không sửa. */
export default function StaffPreordersClient({ defaultView = 'tables' }: { defaultView?: View }) {
  const { enabled, rows, error, now } = useStaffPreorders()
  const [view, setView] = useState<View>(defaultView)

  return (
    <div className="h-full overflow-y-auto overscroll-contain">
      <div className="mx-auto flex w-full max-w-md flex-col gap-3 px-4 py-3">
        <h1 className="text-lg font-semibold text-foreground">Khách đặt hôm nay</h1>
        <div className="flex gap-1 rounded-xl bg-slate-200 p-1">
          {([['tables', 'Theo bàn'], ['dishes', 'Gom món']] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              onClick={() => setView(key)}
              className="min-h-11 flex-1 cursor-pointer rounded-lg text-sm font-semibold text-foreground aria-pressed:bg-surface"
            >
              {label}
            </button>
          ))}
        </div>
        {error && <Banner tone="warning" title="Chưa cập nhật được danh sách đặt trước">{error}</Banner>}
        {!enabled
          ? <EmptyState>Quán chưa bật nhận đặt bàn</EmptyState>
          : rows === null
            ? !error && <p className="py-6 text-center text-sm text-muted">Đang tải…</p>
            : rows.length === 0
              ? <EmptyState>Hôm nay không còn khách đặt nào chưa đến</EmptyState>
              : view === 'tables'
                ? rows.map((r) => <BookingCard key={r.reservationId} row={r} now={now} />)
                : <Dishes rows={rows} />}
      </div>
    </div>
  )
}

function BookingCard({ row: r, now }: { row: StaffPreorder; now: number }) {
  const countdown = arrivalCountdown(r.arrivalAt, now)
  return (
    <section className="rounded-xl border border-border bg-surface p-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="min-w-0 text-base font-bold text-foreground tabular [overflow-wrap:anywhere]">
          {arrivalTime(r.arrivalAt)} <span className="ml-1 text-primary">{tablesLabel(r)}</span>
        </h2>
        <span className={cn('shrink-0 text-[13px] font-semibold tabular', COUNTDOWN_TONE[countdown.state])}>{countdown.label}</span>
      </div>
      <p className="mt-0.5 text-sm text-muted [overflow-wrap:anywhere]">
        {`${r.customerName} · ${r.partySize} khách · ${r.kitchen ? KITCHEN_LABEL[r.kitchen] : 'chưa chọn món'}`}
      </p>
      {r.items.length > 0 && (
        <ul className="mt-2 space-y-1 border-t border-border pt-2 text-[15px] text-foreground">
          {r.items.map((i, n) => {
            const extras = itemExtras(i)
            return (
              <li key={n} className="flex gap-2">
                <b className="w-8 shrink-0 tabular">{`${i.quantity}×`}</b>
                <span className="min-w-0 [overflow-wrap:anywhere]">{i.name}{extras && <b className="font-semibold text-warning">{` (${extras})`}</b>}</span>
              </li>
            )
          })}
        </ul>
      )}
      {r.notes.map((note) => (
        <p key={note} className="mt-2 rounded-lg bg-warning-bg px-2.5 py-1.5 text-sm text-warning [overflow-wrap:anywhere]">{`Ghi chú: ${note}`}</p>
      ))}
    </section>
  )
}

function Dishes({ rows }: { rows: StaffPreorder[] }) {
  const picked = rows.filter((r) => r.items.length > 0)
  const empty = rows.filter((r) => r.items.length === 0)
  const from = picked.length ? arrivalTime(picked[0].arrivalAt) : ''
  const to = picked.length ? arrivalTime(picked[picked.length - 1].arrivalAt) : ''
  return (
    <>
      {picked.length > 0 && (
        <>
          <p className="text-sm text-muted">{`Tổng món của ${picked.length} lượt khách đã chọn món, ${from === to ? `lúc ${from}` : `từ ${from} đến ${to}`}`}</p>
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface px-3">
            {gatherDishes(picked).map((d) => (
              <li key={d.name} className="flex items-center gap-3 py-2.5">
                <b className="w-9 shrink-0 text-[22px] leading-none text-primary tabular">{d.quantity}</b>
                <div className="min-w-0">
                  <p className="text-base font-semibold text-foreground [overflow-wrap:anywhere]">{d.name}</p>
                  <p className="text-sm text-muted [overflow-wrap:anywhere]">{d.parts.join(' · ')}</p>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {empty.length > 0 && (
        <p className="text-sm text-muted">{`Chưa chọn món: ${empty.map((r) => `${placeLabel(r)} (${arrivalTime(r.arrivalAt)})`).join(', ')}`}</p>
      )}
    </>
  )
}
