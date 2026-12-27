'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/field'
import type { SessionOrderItem } from '@/lib/actions/table-session'
import { GIFT_REASONS, OTHER_REASON, resolveReason, VOID_REASONS, type BillEditResult } from '@/lib/pos-bill-history'
import { cn } from '@/lib/utils'
import { useBillEdit } from './use-bill-edit'

/** Hộp bỏ / tặng món: một chạm chọn lý do, một chạm xác nhận. Chỉ "Lý do khác" mới phải gõ.
 *  `item` là bản chụp lúc mở hộp — bill tải lại bên dưới không đổi món đang thao tác. */
export default function VoidReasonDialog({ item, type, busy, onClose, onSubmit }: {
  item: SessionOrderItem
  type: 'cancelled' | 'gift'
  busy: boolean
  onClose: () => void
  /** ok thì đóng hộp; lỗi thì hiện ngay trong hộp, giữ lý do đã chọn. */
  onSubmit: (reason: string) => Promise<BillEditResult>
}) {
  const [choice, setChoice] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const edit = useBillEdit(busy, onClose)

  const submit = () => {
    const reason = resolveReason(choice, note)
    if (reason) void edit.run(() => onSubmit(reason))
  }

  return (
    <VoidReasonView
      item={item}
      type={type}
      choice={choice}
      note={note}
      error={edit.error}
      sending={edit.sending}
      busy={busy}
      onChoose={(r) => { setChoice(r); edit.clearError() }}
      onNote={(text) => { setNote(text); edit.clearError() }}
      onSubmit={submit}
      onClose={edit.close}
    />
  )
}

/** Phần vẽ của hộp (không giữ state) — test được câu lỗi mà không cần DOM. */
export function VoidReasonView({ item, type, choice, note, error, sending, busy, onChoose, onNote, onSubmit, onClose }: {
  item: SessionOrderItem
  type: 'cancelled' | 'gift'
  choice: string | null
  note: string
  error: string | null
  sending: boolean
  busy: boolean
  onChoose: (choice: string) => void
  onNote: (note: string) => void
  onSubmit: () => void
  onClose: () => void
}) {
  const locked = busy || sending
  const reason = resolveReason(choice, note)
  const label = type === 'cancelled' ? 'Bỏ món' : 'Tặng món'

  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!locked}
      title={`${label}: ${item.name} ×${item.quantity}`}
      footer={
        <>
          {error && <p role="alert" className="w-full rounded-lg border border-critical-border bg-critical-bg px-3 py-2 text-sm text-critical">{error}</p>}
          <Button onClick={onClose} disabled={locked}>Huỷ</Button>
          <Button variant={type === 'cancelled' ? 'danger' : 'primary'} isLoading={sending} disabled={!reason || (busy && !sending)} onClick={onSubmit}>
            {label}
          </Button>
        </>
      }
    >
      <div role="group" aria-label="Lý do" className="flex flex-wrap gap-2">
        {[...(type === 'cancelled' ? VOID_REASONS : GIFT_REASONS), OTHER_REASON].map((r) => (
          <Button
            key={r}
            aria-pressed={choice === r}
            disabled={locked}
            onClick={() => onChoose(r)}
            className={cn('md:min-h-11', choice === r && 'border-orange-600 bg-orange-50 font-bold text-orange-800 ring-1 ring-orange-600 hover:bg-orange-50')}
          >
            {r === OTHER_REASON ? `${r}…` : r}
          </Button>
        ))}
      </div>
      {choice === OTHER_REASON && (
        <Input
          autoFocus
          aria-label={OTHER_REASON}
          maxLength={200}
          value={note}
          disabled={locked}
          onChange={(e) => onNote(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') onSubmit() }}
          className="mt-3"
        />
      )}
    </Dialog>
  )
}
