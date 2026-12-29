'use client'

import { Fragment, useState } from 'react'
import { ChevronDown, EllipsisVertical, Gift, Hash, RotateCcw, Trash2 } from 'lucide-react'
import type { OpenTableSession, SessionOrderItem } from '@/lib/actions/table-session'
import type { BillLine, BillLot } from '@/lib/bill-lines'
import { normalizeTableSearch } from '@/lib/pos-floor-grid'
import { pendingVoid } from '@/lib/void-request'
import { Input } from '@/components/ui/field'
import { cn } from '@/lib/utils'

const dong = (n: number) => n.toLocaleString('vi-VN') + 'đ'
// Cột tên co được (minmax 0) để tên dài không đẩy SL / tiền / menu ra ngoài.
const ROW = 'grid grid-cols-[minmax(0,1fr)_40px_92px_28px] items-center gap-2 text-sm'
const NAME = 'min-w-0 [overflow-wrap:anywhere]'

type Actions = {
  busy: boolean
  onAdjust: (item: SessionOrderItem, type: 'cancelled' | 'gift') => void
  onQty: (item: SessionOrderItem) => void
  onRestore: (itemId: string) => void
}
type RowProps = Actions & { line: BillLine; labelOf: (lot: BillLot) => string }

/** Danh sách món của bill: dòng gộp bấm mở ra từng lượt; dòng một lượt có menu ⋮ ngay. */
export default function BillLines({ lines, labelOf, sessionName, ...actions }: Actions & {
  lines: BillLine[]
  labelOf: (lot: BillLot) => string
  /** Bill nhiều mâm: tên đứng đầu từng nhóm. Không truyền = không chia nhóm. */
  sessionName?: (session: OpenTableSession) => string
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const toggle = (key: string) => setOpen((prev) => {
    const next = new Set(prev)
    if (!next.delete(key)) next.add(key)
    return next
  })
  return (
    <ul className="divide-y divide-slate-100">
      {lines.map((line, i) => (
        <Fragment key={line.key}>
          {sessionName && line.sessionId !== lines[i - 1]?.sessionId && (
            <li className="bg-slate-50 px-1 py-1 text-[12px] font-semibold text-slate-700">{sessionName(line.lots[0].session)}</li>
          )}
          <BillLineRow line={line} expanded={open.has(line.key)} onToggle={() => toggle(line.key)} labelOf={labelOf} {...actions} />
        </Fragment>
      ))}
    </ul>
  )
}

/** Một dòng của bill (P01): tên · SL · thành tiền · menu ⋮ hoặc mũi tên mở các lượt. */
export function BillLineRow({ line, expanded, onToggle, labelOf, ...actions }: RowProps & { expanded: boolean; onToggle: () => void }) {
  const toppingText = line.toppings.join(', ')
  if (line.lots.length === 1) {
    const { item: it } = line.lots[0]
    const cancelled = it.void_type === 'cancelled'
    const gift = it.void_type === 'gift'
    return (
      <li className={cn(ROW, 'relative py-2', gift && 'bg-amber-50/60')}>
        <span className={NAME}>
          <span className={cn('block font-semibold', cancelled ? 'text-red-600 line-through' : 'text-slate-900')}>{it.name}</span>
          {toppingText && <span className="block text-[12px] text-slate-500">+ {toppingText}</span>}
          {cancelled && (
            <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[12px]">
              <span className="rounded bg-red-100 px-1 font-bold text-red-700">{it.void_reason ? 'Lý do' : 'Đã bỏ'}</span>
              {it.void_reason && <span className="text-slate-600">{it.void_reason}</span>}
            </span>
          )}
          {gift && (
            <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[12px]">
              <span className="rounded bg-amber-200 px-1 font-bold text-amber-900">Đã tặng</span>
              {it.void_reason && <span className="text-slate-600">Lý do: {it.void_reason}</span>}
            </span>
          )}
          {/* Hai dòng cùng món đã bỏ trông hệt nhau: ghi lượt để khôi phục đúng dòng. */}
          {it.void_type && <span className="mt-0.5 block text-[12px] text-slate-500">{labelOf(line.lots[0])}</span>}
          <VoidPending items={[it]} />
          <QtyChanges item={it} />
        </span>
        <span className="text-center font-semibold text-slate-700 tabular">x{line.quantity}</span>
        <span className={cn('text-right font-bold tabular', it.void_type ? 'text-slate-400' : 'text-slate-900')}>{dong(line.amount)}</span>
        <ItemMenu item={it} label={`Điều chỉnh ${it.name}`} {...actions} />
      </li>
    )
  }
  return (
    <li>
      <button type="button" aria-expanded={expanded} onClick={onToggle} className={cn(ROW, 'min-h-11 w-full cursor-pointer py-2 text-left hover:bg-slate-50')}>
        <span className={NAME}>
          <span className="block font-semibold text-slate-900">{line.name}</span>
          {toppingText && <span className="block text-[12px] text-slate-500">+ {toppingText}</span>}
          <VoidPending items={line.lots.map((lot) => lot.item)} />
        </span>
        <span className="text-center font-semibold text-slate-700 tabular">x{line.quantity}</span>
        <span className="text-right font-bold text-slate-900 tabular">{dong(line.amount)}</span>
        <ChevronDown className={cn('size-4 justify-self-center text-slate-400 transition-transform', expanded && 'rotate-180')} aria-hidden />
      </button>
      {expanded && (
        <ul className="mb-2 rounded-lg bg-slate-50">
          {line.lots.map((lot) => {
            const label = labelOf(lot)
            return (
              <li key={lot.item.id} className={cn(ROW, 'py-1.5')}>
                <span className={cn(NAME, 'pl-3 text-[13px] text-slate-600')}>
                  {label}
                  <VoidPending items={[lot.item]} />
                  <QtyChanges item={lot.item} />
                </span>
                <span className="text-center text-slate-700 tabular">x{lot.item.quantity}</span>
                <span />
                <ItemMenu item={lot.item} label={`Điều chỉnh ${lot.item.name} · ${label}`} {...actions} />
              </li>
            )
          })}
        </ul>
      )}
    </li>
  )
}

/** Nhân viên đang xin huỷ, thu ngân chưa quyết: tiền chưa đổi. Dòng gộp cộng các lượt đang xin. */
function VoidPending({ items }: { items: SessionOrderItem[] }) {
  const quantity = items.reduce((n, i) => n + (pendingVoid(i)?.quantity ?? 0), 0)
  if (quantity === 0) return null
  return (
    <span className="mt-0.5 flex text-[12px]">
      <span className="rounded bg-red-100 px-1 font-bold text-red-700 tabular">Đang xin huỷ ×{quantity}</span>
    </span>
  )
}

function QtyChanges({ item }: { item: SessionOrderItem }) {
  return item.qty_changes?.map((c, i) => (
    <span key={i} className="mt-0.5 flex flex-wrap items-center gap-1 text-[12px]">
      <span className="rounded bg-indigo-100 px-1 font-bold text-indigo-800 tabular">SL {c.old_quantity}→{c.new_quantity}</span>
      <span className="text-slate-600">{c.reason}</span>
    </span>
  ))
}

// Món cuối danh sách: menu mở xuống dưới mép khung cuộn (màn nhỏ) → cuộn cho thấy đủ các nút.
const showWhole = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })

/** Menu ⋮ (Số lượng / Tặng / Bỏ / Khôi phục) — luôn thao tác trên đúng một order_item. */
function ItemMenu({ item, label, busy, onAdjust, onQty, onRestore }: Actions & { item: SessionOrderItem; label: string }) {
  const [menu, setMenu] = useState(false)
  return (
    <span className="relative flex justify-end" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setMenu(false) }}>
      <button
        type="button"
        aria-label={label}
        aria-expanded={menu}
        disabled={busy}
        onClick={() => setMenu((v) => !v)}
        className="grid size-7 cursor-pointer place-items-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed"
      >
        <EllipsisVertical className="size-4" aria-hidden />
      </button>
      {menu && (
        <span ref={showWhole} role="menu" className="absolute top-8 right-0 z-20 flex w-36 flex-col rounded-lg border border-slate-200 bg-white p-1 shadow-modal">
          {item.void_type ? (
            <button type="button" role="menuitem" onClick={() => { setMenu(false); onRestore(item.id) }} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-slate-100">
              <RotateCcw className="size-4 text-slate-500" aria-hidden />Khôi phục
            </button>
          ) : (
            <>
              <button type="button" role="menuitem" onClick={() => { setMenu(false); onQty(item) }} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-slate-100">
                <Hash className="size-4 text-indigo-600" aria-hidden />Số lượng
              </button>
              <button type="button" role="menuitem" onClick={() => { setMenu(false); onAdjust(item, 'gift') }} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-slate-100">
                <Gift className="size-4 text-amber-600" aria-hidden />Tặng món
              </button>
              <button type="button" role="menuitem" onClick={() => { setMenu(false); onAdjust(item, 'cancelled') }} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 text-left text-sm text-red-700 hover:bg-red-50">
                <Trash2 className="size-4" aria-hidden />Bỏ món
              </button>
            </>
          )}
        </span>
      )}
    </span>
  )
}

/** Ô tìm món đã gọi. Chỉ lọc danh sách đang xem — tổng tiền không đổi theo lọc. */
export function BillSearch({ query, onChange, shown, total }: { query: string; onChange: (query: string) => void; shown: number; total: number }) {
  const filtering = normalizeTableSearch(query) !== ''
  return (
    <div className="mb-3">
      <Input type="search" value={query} onChange={(e) => onChange(e.target.value)} placeholder="Tìm món đã gọi…" aria-label="Tìm món đã gọi" />
      {filtering && (
        <p role="status" className="mt-1 text-[12px] text-slate-500 tabular">
          {shown === 0 ? 'Không có món nào khớp từ khoá này.' : `Đang hiện ${shown}/${total} món`}
        </p>
      )}
    </div>
  )
}
