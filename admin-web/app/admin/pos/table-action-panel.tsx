'use client'

// Cột phải khi đang chuyển / thêm / nhập / đổi bàn: nhắc bấm bàn trên sơ đồ, rồi cho xem lại từ → đến trước khi gửi.
// Dưới xl là sheet đáy thấp, không nền mờ: sơ đồ phía trên vẫn bấm được.

import { ArrowLeftRight, ArrowRight, Check, CheckCircle2, Combine, MousePointerClick, Move, Plus, TriangleAlert } from 'lucide-react'
import type { TableAction, TableActionView } from '@/lib/table-action'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Khung } from './bill-panel'
import { TableBox } from './table-actions'

const ICON = { move: <Move />, add: <Plus />, join: <Combine />, resMove: <Move />, resSwap: <ArrowLeftRight /> }

const chip = (active: boolean) => cn(
  'min-h-10 cursor-pointer rounded-lg border px-2.5 py-1.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60',
  active ? 'border-orange-600 bg-orange-50 text-orange-700' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
)

function Choices({ label, items, value, busy, onPick }: {
  label: string
  items: { id: string | null; label: string }[]
  value: string | null
  busy: boolean
  onPick: (id: string | null) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="mb-3">
      <p className="mb-1.5 text-sm font-semibold text-slate-900">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {items.map((i) => (
          <button key={i.id ?? 'all'} type="button" role="radio" aria-checked={value === i.id} disabled={busy} onClick={() => onPick(i.id)} className={chip(value === i.id)}>{i.label}</button>
        ))}
      </div>
    </div>
  )
}

export default function TableActionPanel({ action, view, busy, error, onChange, onConfirm, onCancel }: {
  action: TableAction
  view: TableActionView
  busy: boolean
  error: string | null
  onChange: (next: TableAction) => void
  onConfirm: () => void
  onCancel: () => void
}) {
  const { review } = view
  return (
    <Khung
      icon={ICON[action.kind]}
      tieuDe={view.title}
      moTa={view.subtitle || undefined}
      closeLabel="Huỷ thao tác bàn"
      ariaLabel="Thao tác bàn"
      nonModal
      onDismiss={onCancel}
      footer={
        <>
          {review && (
            <Button variant="primary" size="touch" icon={action.kind === 'resSwap' ? <ArrowLeftRight /> : <Check />} isLoading={busy} onClick={onConfirm} className="w-full font-bold">
              {review.confirm}
            </Button>
          )}
          <Button variant={review ? 'ghost' : 'outline'} disabled={busy} onClick={onCancel} className={cn('w-full', review && 'mt-1')}>
            {view.sourceGone ? 'Đóng' : 'Huỷ, quay lại'}
          </Button>
        </>
      }
    >
      {error && <p role="alert" className="mb-3 rounded-lg border border-critical-border bg-critical-bg px-3 py-2 text-sm text-critical">{error}</p>}
      {/* Đang gửi thì dữ liệu có thể đã đổi theo chính thao tác này: đừng báo "bàn không còn dùng được". */}
      {view.problem && !busy && <p role="alert" className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">{view.problem}</p>}

      {view.scopes.length > 0 && (
        <Choices label="Chuyển bàn nào?" items={view.scopes} value={action.fromTableId} busy={busy} onPick={(id) => onChange({ ...action, fromTableId: id })} />
      )}

      {!review && !view.sourceGone && (
        <p className="flex items-center gap-3 rounded-xl border border-dashed border-orange-500 bg-orange-50 px-3 py-4 text-[15px] font-semibold text-orange-800">
          <MousePointerClick className="size-6 shrink-0" aria-hidden />{view.hint}
        </p>
      )}

      {view.choices.length > 0 && (
        <Choices label="Đổi với khách nào?" items={view.choices} value={view.target} busy={busy} onPick={(id) => onChange({ ...action, target: id })} />
      )}

      {/* Trên cùng: màn nhỏ phải cuộn mới thấy phần dưới, mà nút xác nhận thì luôn hiện. */}
      {review?.warnings.map((w) => (
        <p key={w} className="mb-3 flex gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-900"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{w}</p>
      ))}
      {review?.diagram && (
        <div className="flex items-start justify-center gap-2 rounded-xl bg-slate-50 px-2 py-4 text-center">
          {([review.diagram.left, null, review.diagram.right] as const).map((box, i) => box === null ? (
            <span key={i} className="mt-4 shrink-0 text-orange-600 [&>svg]:size-6" aria-hidden>{review.diagram!.sign === 'plus' ? <Plus /> : <ArrowRight />}</span>
          ) : (
            <div key={i} className="min-w-0 flex-1">
              <TableBox kind={box.kind} label={box.label} />
              <p className="mt-1.5 text-[13px] leading-4 break-words text-slate-600">{box.caption}</p>
            </div>
          ))}
        </div>
      )}
      {review && review.rows.length > 0 && (
        <ul className="divide-y divide-slate-200 rounded-xl bg-slate-50 px-3">
          {review.rows.map((row, i) => (
            <li key={i} className="flex items-center justify-between gap-2 py-2.5">
              <span className="min-w-0 flex-1 text-sm leading-5"><b className="block break-words text-slate-900">{row.who}</b><span className="text-slate-600 tabular">{row.detail}</span></span>
              <TableBox kind="free" label={row.from} className="min-h-12 min-w-16 max-w-24 text-base" />
              <ArrowRight className="size-5 shrink-0 text-orange-600" aria-hidden />
              <TableBox kind="booked" label={row.to} className="min-h-12 min-w-16 max-w-24 text-base" />
            </li>
          ))}
        </ul>
      )}
      {review && (
        <ul className="mt-3 space-y-1.5 text-sm text-slate-800">
          {review.facts.map((f) => <li key={f} className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />{f}</li>)}
        </ul>
      )}
    </Khung>
  )
}
