'use client'

import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/field'
import type { SessionOrderItem } from '@/lib/actions/table-session'
import { GIFT_REASONS, OTHER_REASON, resolveReason, VOID_REASONS } from '@/lib/pos-bill-history'
import { cn } from '@/lib/utils'

/** Hộp bỏ / tặng món: một chạm chọn lý do, một chạm xác nhận. Chỉ "Lý do khác" mới phải gõ.
 *  `item` là bản chụp lúc mở hộp — bill tải lại bên dưới không đổi món đang thao tác. */
export default function VoidReasonDialog({ item, type, busy, onClose, onSubmit }: {
  item: SessionOrderItem
  type: 'cancelled' | 'gift'
  busy: boolean
  onClose: () => void
  /** Trả true khi lưu xong để đóng hộp; false thì giữ hộp + lý do đã chọn. */
  onSubmit: (reason: string) => Promise<boolean>
}) {
  const [choice, setChoice] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)
  // Ref chặn bấm đúp: hai cú chạm liền nhau tới trước khi state kịp render lại.
  const sendingRef = useRef(false)
  const locked = busy || sending
  const reason = resolveReason(choice, note)
  const label = type === 'cancelled' ? 'Bỏ món' : 'Tặng món'

  const submit = async () => {
    if (!reason || locked || sendingRef.current) return
    sendingRef.current = true
    setSending(true)
    try {
      if (await onSubmit(reason)) onClose()
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }
  // Nút X của Dialog gọi onClose kể cả khi dismissible=false, nên phải tự chặn lúc đang lưu.
  const close = () => { if (!locked && !sendingRef.current) onClose() }

  return (
    <Dialog
      open
      onClose={close}
      dismissible={!locked}
      title={`${label}: ${item.name} ×${item.quantity}`}
      footer={
        <>
          <Button onClick={close} disabled={locked}>Huỷ</Button>
          <Button variant={type === 'cancelled' ? 'danger' : 'primary'} isLoading={sending} disabled={!reason || (busy && !sending)} onClick={() => void submit()}>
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
            onClick={() => setChoice(r)}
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
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void submit() }}
          className="mt-3"
        />
      )}
    </Dialog>
  )
}
