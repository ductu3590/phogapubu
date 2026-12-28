'use client'

import { useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Field, Input, Textarea } from '@/components/ui/field'
import { setSessionInfo, type OpenTableSession } from '@/lib/actions/table-session'
import { CUSTOMER_NAME_MAX, saveSessionInfo, SESSION_NOTE_MAX, sessionInfoSnapshot } from '@/lib/session-info'

/** Form sửa tên khách + ghi chú của bàn. Chỉ gồm ô, câu lỗi và nút: nơi dùng tự bọc hộp thoại / ngăn kéo.
 *  `onSaved` chỉ gọi khi server đã xác nhận, hoặc khi không sửa gì. */
export default function SessionInfoForm({ session, onSaved, onCancel, onSavingChange }: {
  session: OpenTableSession
  onSaved: () => void
  onCancel: () => void
  /** Để nơi dùng khoá đóng (nút X, Esc, bấm nền) trong lúc đang lưu; báo false trước khi gọi `onSaved`. */
  onSavingChange?: (saving: boolean) => void
}) {
  // Giá trị "trước" chốt lúc mở: bill tải lại giữa chừng không xoá chữ đang gõ, cũng không đổi mốc so sánh.
  const [before] = useState(() => sessionInfoSnapshot(session))
  const [name, setName] = useState(before.name)
  const [note, setNote] = useState(before.note)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // Ref chặn gửi đúp: hai cú chạm liền nhau tới trước khi state kịp render lại.
  const savingRef = useRef(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (savingRef.current) return
    savingRef.current = true
    setSaving(true)
    setError(null)
    const result = await saveSessionInfo(before.sessionId, before, { name, note }, setSessionInfo, onSavingChange)
    savingRef.current = false
    setSaving(false)
    if (result.ok) onSaved()
    else setError(result.error)
  }

  return (
    <SessionInfoView
      name={name}
      note={note}
      error={error}
      saving={saving}
      onName={(value) => { setName(value); setError(null) }}
      onNote={(value) => { setNote(value); setError(null) }}
      onSubmit={submit}
      onCancel={onCancel}
    />
  )
}

/** Phần vẽ của form (không giữ state) — test được lúc đang lưu / lỗi mà không cần DOM. */
export function SessionInfoView({ name, note, error, saving, onName, onNote, onSubmit, onCancel }: {
  name: string
  note: string
  error: string | null
  saving: boolean
  onName: (name: string) => void
  onNote: (note: string) => void
  onSubmit: (event: FormEvent) => void
  onCancel: () => void
}) {
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <Field label="Tên khách" htmlFor="session-customer-name" hint="Xoá trống thì dùng tên khách đã đặt bàn, nếu có.">
        <Input id="session-customer-name" autoComplete="off" maxLength={CUSTOMER_NAME_MAX} value={name} disabled={saving}
          onChange={(e) => onName(e.target.value)} className="md:h-11" />
      </Field>
      <Field label="Ghi chú" htmlFor="session-note" hint={`${note.length}/${SESSION_NOTE_MAX}`}>
        <Textarea id="session-note" rows={3} maxLength={SESSION_NOTE_MAX} value={note} disabled={saving}
          onChange={(e) => onNote(e.target.value)} />
      </Field>
      {error && <p role="alert" className="rounded-lg border border-critical-border bg-critical-bg px-3 py-2 text-sm text-critical">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button size="touch" onClick={onCancel} disabled={saving}>Đóng</Button>
        <Button size="touch" type="submit" variant="primary" isLoading={saving}>Lưu</Button>
      </div>
    </form>
  )
}
