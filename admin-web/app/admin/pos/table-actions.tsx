'use client'

// Ô bấm có hình cho các thao tác bàn (anh Tú duyệt ảnh 2027-01-02): thay các danh sách dài trong "Thao tác khác".
// Bấm ô chỉ BẮT ĐẦU thao tác; chọn bàn làm trên Sơ đồ, luật ở lib/table-action.ts.

import type { ReactNode } from 'react'
import { ArrowLeftRight, ArrowRight, Plus, Smartphone, Trash2 } from 'lucide-react'
import type { OpenTableSession } from '@/lib/actions/table-session'
import type { ReservationActionKind, SessionActionKind, TableActionKind } from '@/lib/table-action'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export type TableBoxKind = 'busy' | 'free' | 'booked'

/** Hình một cái bàn: có khách viền xanh, khách đặt viền cam, trống viền nét đứt. */
export function TableBox({ kind, label, className }: { kind: TableBoxKind; label?: string; className?: string }) {
  return (
    <span
      className={cn(
        'inline-grid shrink-0 place-items-center border-2 font-bold',
        label === undefined ? 'h-6 w-7 rounded-md' : 'min-h-14 min-w-20 max-w-full rounded-xl px-2 py-1 text-center text-lg leading-6 break-words',
        kind === 'busy' && 'border-emerald-600 bg-emerald-50 text-emerald-700',
        kind === 'booked' && 'border-orange-500 bg-orange-50 text-orange-700',
        kind === 'free' && 'border-dashed border-slate-400 bg-white text-slate-600',
        className,
      )}
    >
      {label}
    </span>
  )
}

const sign = 'size-4 shrink-0 text-orange-600'
const PICTURE: Record<TableActionKind, ReactNode> = {
  move: <><TableBox kind="free" /><ArrowRight className={sign} strokeWidth={2.5} /><TableBox kind="busy" /></>,
  add: <><TableBox kind="busy" /><Plus className={sign} strokeWidth={2.5} /><TableBox kind="free" /></>,
  join: <><TableBox kind="busy" /><ArrowRight className={sign} strokeWidth={2.5} /><span className="flex -space-x-2.5"><TableBox kind="busy" /><TableBox kind="busy" /></span></>,
  resMove: <><TableBox kind="free" /><ArrowRight className={sign} strokeWidth={2.5} /><TableBox kind="booked" /></>,
  resSwap: <><TableBox kind="booked" /><ArrowLeftRight className={sign} strokeWidth={2.5} /><TableBox kind="booked" /></>,
}
const LABEL: Record<TableActionKind, { title: string; sub: string }> = {
  move: { title: 'Chuyển bàn', sub: 'Sang bàn trống' },
  add: { title: 'Thêm bàn', sub: 'Ngồi rộng thêm' },
  join: { title: 'Nhập bàn', sub: 'Chung hoá đơn' },
  resMove: { title: 'Chuyển bàn', sub: 'Sang bàn trống' },
  resSwap: { title: 'Đổi với khách khác', sub: 'Hai khách đổi bàn' },
}

function ActionTile({ kind, blocked, busy, onStart }: { kind: TableActionKind; blocked: string | null; busy: boolean; onStart: () => void }) {
  const { title, sub } = LABEL[kind]
  return (
    <button
      type="button"
      disabled={busy || blocked !== null}
      onClick={onStart}
      className="flex min-h-[104px] cursor-pointer flex-col items-center justify-between gap-1.5 rounded-xl border border-slate-300 bg-white px-1 py-3 text-center transition-colors hover:border-orange-600 hover:bg-orange-50 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50"
    >
      <span aria-hidden className={cn('flex h-8 items-center gap-1', blocked !== null && 'opacity-40 grayscale')}>{PICTURE[kind]}</span>
      <span>
        <b className={cn('block text-[15px] leading-5 font-bold', blocked === null ? 'text-slate-900' : 'text-slate-500')}>{title}</b>
        <span className="block text-[12.5px] leading-4 text-slate-600">{blocked ?? sub}</span>
      </span>
    </button>
  )
}

/** Khối thao tác bàn ở cuối hoá đơn. Phiên đã hết hạn (đóng, còn nợ) không còn giữ bàn nên chỉ còn hai nút dưới. */
export function SessionTableActions({ session, blocked, busy, onStart, onReleaseHost, onReset }: {
  session: OpenTableSession
  blocked: Record<SessionActionKind, string | null>
  busy: boolean
  onStart: (kind: SessionActionKind) => void
  onReleaseHost: () => void
  onReset: () => void
}) {
  return (
    <section aria-label={`Thao tác ${session.table_number}`} className="mt-4 border-t border-slate-200 pt-3">
      <p className="mb-2 text-sm font-semibold text-slate-900">{session.tables.length > 1 ? `Mâm ${session.table_number}` : `Thao tác ${session.table_number}`}</p>
      {session.status === 'open' && (
        <div className="mb-2 grid grid-cols-3 gap-2">
          {(['move', 'add', 'join'] as const).map((kind) => (
            <ActionTile key={kind} kind={kind} blocked={blocked[kind]} busy={busy} onStart={() => onStart(kind)} />
          ))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button icon={<Smartphone />} onClick={onReleaseHost} disabled={busy} className="px-2" title="Khách hết pin hoặc đổi máy: cho người khác ở bàn gọi món">Nhả quyền gọi món</Button>
        <Button variant="danger" icon={<Trash2 />} onClick={onReset} disabled={busy} title="Huỷ đơn chưa nấu và chưa thu tiền, đóng phiên">Bỏ bàn</Button>
      </div>
      <p className="mt-1.5 text-right text-[12.5px] text-slate-600">Bỏ bàn: đóng bàn, không thu tiền</p>
    </section>
  )
}

/** Mục "Đổi chỗ" trong khung khách đặt bàn chưa đến. */
export function ReservationTableActions({ blocked, busy, onStart }: {
  blocked: Record<ReservationActionKind, string | null>
  busy: boolean
  onStart: (kind: ReservationActionKind) => void
}) {
  return (
    <section aria-label="Đổi chỗ">
      <p className="mb-2 font-semibold text-foreground">Đổi chỗ</p>
      <div className="grid grid-cols-2 gap-2">
        {(['resMove', 'resSwap'] as const).map((kind) => (
          <ActionTile key={kind} kind={kind} blocked={blocked[kind]} busy={busy} onStart={() => onStart(kind)} />
        ))}
      </div>
    </section>
  )
}
