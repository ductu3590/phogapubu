import { useRef, useState } from 'react'
import { saveBillEdit, type BillEditResult } from '@/lib/pos-bill-history'

/** Một lần lưu của hộp sửa bill (bỏ / tặng món, số lượng, giảm giá): ok thì đóng hộp; lỗi thì giữ nguyên chỗ đang nhập
 *  và trả câu lỗi để hộp tự hiện (băng lỗi của trang nằm sau lớp mờ, không đọc được). */
export function useBillEdit(busy: boolean, onClose: () => void) {
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  // Ref chặn bấm đúp: hai cú chạm liền nhau tới trước khi state kịp render lại.
  const sendingRef = useRef(false)

  const run = async (send: () => Promise<BillEditResult>) => {
    if (busy || sendingRef.current) return
    sendingRef.current = true
    setSending(true)
    setError(null)
    const result = await saveBillEdit(send)
    sendingRef.current = false
    setSending(false)
    if (result.ok) onClose()
    else setError(result.error)
  }

  return {
    error,
    sending,
    clearError: () => setError(null),
    run,
    // Nút X của Dialog gọi onClose kể cả khi dismissible=false, nên phải tự chặn lúc đang lưu.
    close: () => { if (!busy && !sendingRef.current) onClose() },
  }
}
