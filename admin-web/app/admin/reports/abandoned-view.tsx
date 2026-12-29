'use client'

import { ChevronDown, Trash2, Utensils, Wallet } from 'lucide-react'
import { EmptyState } from '@/components/ui/feedback'
import { cn, formatVND } from '@/lib/utils'
import { deltaPercent } from '@/lib/reports/compare'
import {
  lotAdjustment, lotCallerLabel, lotTitle, type AbandonedLot, type AbandonedRow, type AbandonedTotals, type ReportHead,
} from '@/lib/reports/sales'
import { KpiCard } from './kpi-card'
import { EMPTY_TEXT, formatClock, formatQty } from './report-format'

// Tab "Bàn đã bỏ": mỗi bàn bị bỏ khi chưa thu tiền, theo GIỜ BỎ (server đã sắp mới nhất trước). Tiền ở đây là tiền
// KHÔNG thu. Dùng <details> nên bấm mở được trên điện thoại.

/** Một lượt gọi: "Lượt #01 · 18:05 · Lan" + các món; món đã bỏ riêng gạch ngang. */
function Lot({ lot }: { lot: AbandonedLot }) {
  const adj = lotAdjustment(lot)
  const title = [lotTitle(lot.orderSource, lot.turnNo), formatClock(lot.createdAt), lotCallerLabel(lot.orderSource, lot.createdByName)].join(' · ')
  return (
    <li className="px-4 py-3">
      <p className="text-[13px] font-semibold tabular text-muted">{title}</p>
      <ul className="mt-1.5 space-y-1">
        {lot.items.map((i, n) => (
          <li key={n} className="flex items-start justify-between gap-3 text-sm">
            <p className={cn('min-w-0 text-foreground', i.voided && 'text-muted line-through')}>
              {formatQty(i.quantity)} × {i.name}
              {i.toppings.length ? <span className="text-muted"> ({i.toppings.join(', ')})</span> : null}
            </p>
            <p className="shrink-0 tabular text-foreground">
              {i.voided ? <span className="text-muted">Đã bỏ</span> : i.gift ? <span className="text-muted">Tặng</span> : formatVND(i.amount)}
            </p>
          </li>
        ))}
        {adj ? (
          <li className="flex items-start justify-between gap-3 text-sm text-muted">
            <p>{adj.label}</p>
            <p className="shrink-0 tabular">{formatVND(adj.amount)}</p>
          </li>
        ) : null}
      </ul>
    </li>
  )
}

export default function AbandonedView({ head, totals, rows, prev, compareLabel }: {
  head: ReportHead; totals: AbandonedTotals; rows: AbandonedRow[]; prev?: AbandonedTotals | null; compareLabel?: string
}) {
  const d = (cur: number, p: number | undefined) => deltaPercent(cur, p)
  // Kỳ dài hơn một ngày, hoặc một ngày kinh doanh vắt qua nửa đêm, thì giờ bỏ kèm ngày.
  const withDate = head.from !== head.to || new Set(rows.map((r) => formatClock(r.closedAt, true).slice(0, 5))).size > 1

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KpiCard icon={Trash2} tone="red" label="Bàn đã bỏ" value={formatQty(totals.tables)} inverse
          delta={d(totals.tables, prev?.tables)} compareLabel={compareLabel} />
        <KpiCard icon={Wallet} tone="amber" label="Tiền không thu" value={formatVND(totals.amount)} inverse
          delta={d(totals.amount, prev?.amount)} compareLabel={compareLabel} note="Không tính vào doanh thu" />
        <KpiCard icon={Utensils} tone="slate" label="Số món" value={formatQty(totals.itemsQty)} inverse
          delta={d(totals.itemsQty, prev?.itemsQty)} compareLabel={compareLabel} />
      </div>

      <section className="min-w-0 rounded-xl border border-border bg-surface">
        {rows.length === 0 ? <EmptyState>{EMPTY_TEXT}</EmptyState> : (
          <div className="divide-y divide-border">
            {rows.map((r, n) => (
              <details key={r.sessionId || n} className="group">
                <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-item-hover [&::-webkit-details-marker]:hidden">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-foreground">
                      <span className="tabular text-muted">{formatClock(r.closedAt, withDate)}</span>
                      {' · '}<strong className="font-semibold">{r.tableLabel}</strong>
                      {r.customerName ? ` · ${r.customerName}` : null}
                    </p>
                    <p className="text-[12.5px] text-muted">
                      {formatQty(r.itemsQty)} món · Người bỏ: {r.closedByName ?? '—'}
                    </p>
                  </div>
                  <p className="shrink-0 font-semibold tabular text-foreground">{formatVND(r.amount)}</p>
                  <ChevronDown className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <ul className="divide-y divide-border border-t border-border bg-background">
                  {r.orders.map((lot, i) => <Lot key={i} lot={lot} />)}
                </ul>
              </details>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
