'use client'

import { useRef, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { ReasonPicker } from '@/components/reason-picker'
import { Button, IconButton } from '@/components/ui/button'
import { Banner } from '@/components/ui/feedback'
import type { SessionOrderItem } from '@/lib/actions/table-session'
import { requestItemVoid } from '@/lib/actions/void-requests'
import { resolveReason, saveBillEdit, VOID_REASONS } from '@/lib/pos-bill-history'

/** Form xin huỷ một món: số lượng (mặc định cả dòng) + lý do. Chỉ gửi yêu cầu, thu ngân duyệt ở POS.
 *  `item` là bản chụp lúc mở — bill tải lại bên dưới không đổi lựa chọn đang nhập. */
export default function VoidRequestForm({ item, onSaved, onSavingChange }: {
  item: SessionOrderItem
  onSaved: () => void
  /** Để nơi dùng khoá đóng (nút X, Esc, bấm nền) trong lúc đang gửi; báo false trước khi gọi `onSaved`. */
  onSavingChange: (saving: boolean) => void
}) {
  const [quantity, setQuantity] = useState(item.quantity)
  const [choice, setChoice] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  // Ref chặn gửi đúp: hai cú chạm liền nhau tới trước khi state kịp render lại.
  const sendingRef = useRef(false)

  const submit = async () => {
    const reason = resolveReason(choice, note)
    if (!reason || sendingRef.current) return
    sendingRef.current = true
    setSending(true)
    setError(null)
    onSavingChange(true)
    const result = await saveBillEdit(() => requestItemVoid(item.id, quantity, reason))
    sendingRef.current = false
    setSending(false)
    onSavingChange(false)
    if (result.ok) onSaved()
    else setError(result.error)
  }

  return (
    <VoidRequestView
      max={item.quantity}
      quantity={quantity}
      choice={choice}
      note={note}
      error={error}
      sending={sending}
      onQuantity={(n) => { setQuantity(n); setError(null) }}
      onChoose={(r) => { setChoice(r); setError(null) }}
      onNote={(text) => { setNote(text); setError(null) }}
      onSubmit={() => void submit()}
    />
  )
}

/** Phần vẽ (không giữ state) — test được các trạng thái mà không cần DOM. */
export function VoidRequestView({ max, quantity, choice, note, error, sending, onQuantity, onChoose, onNote, onSubmit }: {
  max: number
  quantity: number
  choice: string | null
  note: string
  error: string | null
  sending: boolean
  onQuantity: (quantity: number) => void
  onChoose: (choice: string) => void
  onNote: (note: string) => void
  onSubmit: () => void
}) {
  return (
    <div className="space-y-4">
      {max > 1 && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-foreground">Số lượng xin huỷ</span>
          <div className="flex items-center gap-2">
            <IconButton icon={<Minus />} label="Bớt số lượng" onClick={() => onQuantity(quantity - 1)} disabled={sending || quantity <= 1} className="border border-border-strong md:size-11" />
            <output aria-live="polite" className="min-w-8 text-center text-base font-semibold tabular">{quantity}</output>
            <IconButton icon={<Plus />} label="Thêm số lượng" onClick={() => onQuantity(quantity + 1)} disabled={sending || quantity >= max} className="border border-border-strong md:size-11" />
          </div>
        </div>
      )}
      <div>
        <ReasonPicker reasons={VOID_REASONS} choice={choice} note={note} locked={sending} onChoose={onChoose} onNote={onNote} onEnter={onSubmit} />
      </div>
      {error && <Banner tone="error" title={error} />}
      <Button variant="primary" size="touch" className="w-full" isLoading={sending} disabled={!resolveReason(choice, note)} onClick={onSubmit}>
        Gửi xin huỷ
      </Button>
    </div>
  )
}
