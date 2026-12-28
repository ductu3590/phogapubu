'use client'

import { useState } from 'react'
import SessionInfoForm from '@/components/session-info-form'
import { Dialog } from '@/components/ui/dialog'
import type { OpenTableSession } from '@/lib/actions/table-session'

/** Hộp "Tên khách và ghi chú" ở POS. `session` là bản chụp lúc bấm bút chì do POS giữ: bill tải lại hay phiên
 *  biến mất giữa chừng thì hộp và chữ đang gõ vẫn còn, bấm "Lưu" server trả lời vì sao không lưu được. */
export default function SessionInfoDialog({ session, onClose, onSaved }: {
  session: OpenTableSession
  onClose: () => void
  onSaved: () => void
}) {
  const [saving, setSaving] = useState(false)
  return (
    // Nút X của Dialog gọi onClose kể cả khi dismissible=false nên phải tự chặn lúc đang lưu.
    <Dialog open title={`Tên khách và ghi chú · ${session.table_number}`} onClose={() => { if (!saving) onClose() }} dismissible={!saving}>
      <SessionInfoForm key={session.session_id} session={session} onSaved={onSaved} onCancel={onClose} onSavingChange={setSaving} />
    </Dialog>
  )
}
