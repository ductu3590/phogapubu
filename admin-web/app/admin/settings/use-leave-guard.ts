'use client'

import { useContext, useEffect, useRef, useState } from 'react'
import { ConfigCloseGuardContext } from '@/app/admin/config-close-guard'

/**
 * Hỏi trước khi rời màn lúc còn thay đổi chưa lưu. Đóng tab / tải lại: trình duyệt tự hỏi (beforeunload). Bấm liên kết
 * trong ứng dụng: chặn ở pha capture của document, TRƯỚC khi <Link> của Next nhận được, rồi để màn hiện hộp xác nhận.
 * Nằm trong hộp Cài đặt: đóng hộp cũng hỏi (config-close-guard.ts).
 */
export function useLeaveGuard(dirty: boolean) {
  // Việc đang chờ người dùng đồng ý: bấm lại liên kết, hoặc đóng hộp Cài đặt.
  const [pending, setPending] = useState<{ go: () => void } | null>(null)
  const leaving = useRef(false)
  const closeGuardRef = useContext(ConfigCloseGuardContext)

  useEffect(() => {
    if (!dirty) return
    leaving.current = false
    const onUnload = (e: BeforeUnloadEvent) => {
      if (leaving.current) return
      e.preventDefault()
      e.returnValue = ''
    }
    const onClick = (e: MouseEvent) => {
      if (leaving.current || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href]') : null
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download') || a.origin !== window.location.origin) return
      if (a.pathname === window.location.pathname) return
      e.preventDefault()
      e.stopPropagation()
      // Bấm lại đúng liên kết đó (không tự điều hướng) để giữ mọi việc kèm theo của nó, vd. đóng ngăn kéo menu.
      setPending({ go: () => a.click() })
    }
    window.addEventListener('beforeunload', onUnload)
    document.addEventListener('click', onClick, true)
    if (closeGuardRef) closeGuardRef.current = (proceed) => setPending({ go: proceed })
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      document.removeEventListener('click', onClick, true)
      if (closeGuardRef) closeGuardRef.current = null
    }
  }, [dirty, closeGuardRef])

  return {
    asking: pending !== null,
    stay: () => setPending(null),
    leave: () => {
      leaving.current = true
      setPending(null)
      pending?.go()
    },
  }
}
