'use client'

import { useContext, useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { bringToTop, escapeKeyAction, topOpen } from '@/lib/dialog-escape'
import { cn } from '@/lib/utils'
import { IconButton } from './button'
import { ScreenLockContext } from './screen-lock'
import { useBackdropDismiss } from './use-backdrop-dismiss'

/** Esc gọi gì: đóng được thì onClose; khoá (`dismissible=false`) thì onEscape nếu có, không thì không làm gì. */
export function escapeHandler(dismissible: boolean, onClose: () => void, onEscape?: () => void): (() => void) | undefined {
  return dismissible ? onClose : onEscape
}

// Các hộp đang mở, theo thứ tự showModal: chỉ hộp trên cùng nhận Esc.
const openDialogs: HTMLDialogElement[] = []

function showOnTop(dialog: HTMLDialogElement) {
  bringToTop(openDialogs, dialog)
  dialog.showModal()
}

/**
 * Lớp nổi dựng trên <dialog> gốc: tự khoá focus, Esc để đóng, nền mờ phía sau.
 * - `center`: hộp xác nhận / form ngắn (rộng tối đa 480px).
 * - `side`: panel chi tiết. Desktop trượt từ phải (420px), mobile thành sheet từ dưới, cao tối đa 90vh.
 * Header và footer đứng yên, chỉ thân cuộn — nút ở footer không bao giờ đè dòng cuối.
 * `dismissible=false`: không đóng khi bấm ra ngoài (form đang nhập dở, thao tác tiền). Esc khi đó gọi `onEscape` nếu có
 * (vd. hỏi "Bỏ phiếu đang nhập?"), không có thì Esc không làm gì — hành vi cũ của mọi chỗ đang dùng giữ nguyên.
 * Bấm Esc bao nhiêu lần hộp khoá vẫn còn: chặn từ phím (lib/dialog-escape.ts), và nếu trình duyệt vẫn tự đóng thì mở lại.
 * Đang khoá màn hình bằng PIN thì không bao giờ mở hộp (sẽ nằm trên màn khoá); mở khoá xong mới hiện.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  footer,
  placement = 'center',
  dismissible = true,
  hideClose = false,
  onEscape,
  className,
  children,
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  footer?: ReactNode
  placement?: 'center' | 'side'
  dismissible?: boolean
  /** Bỏ nút X (hộp bắt buộc trả lời). */
  hideClose?: boolean
  /** Esc khi `dismissible=false` (mặc định: không làm gì). */
  onEscape?: () => void
  className?: string
  children?: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const backdrop = useBackdropDismiss(onClose, dismissible)
  const screenLocked = useContext(ScreenLockContext)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open && !screenLocked) showOnTop(dialog)
    if (!open && dialog.open) dialog.close()
  }, [open, screenLocked])

  // Nghe ở document chứ không ở <dialog>: nút vừa bấm bị khoá lúc đang lưu thì phím rơi về <body>.
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      const action = escapeKeyAction(event, topOpen(openDialogs) === ref.current)
      if (action === 'ignore') return
      event.preventDefault()
      // Đang khoá PIN: Esc là của màn khoá, hộp nằm dưới không được phản ứng.
      if (action === 'run' && !screenLocked) escapeHandler(dismissible, onClose, onEscape)?.()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, screenLocked, dismissible, onClose, onEscape])

  return (
    <dialog
      ref={ref}
      onCancel={(event) => {
        // Đóng không qua phím Esc (vd. nút Back của Android): vẫn để component cha quyết định (state `open` là nguồn sự thật).
        // React chuyển cancel / close của hộp con lên cả hộp cha → chỉ nhận của chính hộp này.
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        if (!screenLocked) escapeHandler(dismissible, onClose, onEscape)?.()
      }}
      onClose={(event) => {
        // Trình duyệt tự đóng mà component cha vẫn muốn mở → mở lại. Đang khoá PIN thì chờ mở khoá (effect ở trên).
        const dialog = event.currentTarget
        if (event.target === dialog && open && !dialog.open && !screenLocked) showOnTop(dialog)
      }}
      // Bấm nền để đóng: chỉ khi nhấn VÀ thả đều trên nền (quét chọn chữ lỡ thả ra ngoài không đóng, 2026-11-16).
      {...backdrop}
      className={cn(
        'ui-dialog m-0 flex-col overflow-hidden border border-border bg-surface p-0 text-foreground shadow-modal open:flex',
        placement === 'center' &&
          'inset-x-4 top-1/2 mx-auto max-h-[calc(100dvh-2rem)] w-auto max-w-[480px] -translate-y-1/2 rounded-2xl sm:w-full',
        placement === 'side' &&
          'inset-x-0 top-auto bottom-0 max-h-[90dvh] w-full max-w-none rounded-t-2xl md:inset-y-0 md:right-0 md:left-auto md:h-dvh md:max-h-none md:w-[420px] md:rounded-none md:rounded-l-2xl',
        className,
      )}
    >
      <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border py-3 pr-2 pl-5">
        <div className="min-w-0 py-1.5">
          <h2 className="text-base font-semibold text-balance">{title}</h2>
          {description ? <p className="mt-0.5 text-sm text-muted">{description}</p> : null}
        </div>
        {!hideClose && <IconButton icon={<X />} label="Đóng" onClick={onClose} />}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
      {footer ? (
        <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {footer}
        </footer>
      ) : null}
    </dialog>
  )
}
