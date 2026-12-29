'use client'

import { useEffect, useRef, useState } from 'react'

/**
 * Hỏi trước khi rời trang lúc còn thay đổi chưa lưu. Đóng tab / tải lại: trình duyệt tự hỏi (beforeunload). Bấm liên kết
 * trong ứng dụng: chặn ở pha capture của document, TRƯỚC khi <Link> của Next nhận được, rồi để trang hiện hộp xác nhận.
 */
export function useLeaveGuard(dirty: boolean) {
  const [link, setLink] = useState<HTMLAnchorElement | null>(null)
  const leaving = useRef(false)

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
      setLink(a)
    }
    window.addEventListener('beforeunload', onUnload)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      document.removeEventListener('click', onClick, true)
    }
  }, [dirty])

  return {
    asking: link !== null,
    stay: () => setLink(null),
    /** Bấm lại đúng liên kết đó (không tự điều hướng) để giữ mọi việc kèm theo của nó, vd. đóng ngăn kéo menu. */
    leave: () => {
      leaving.current = true
      setLink(null)
      link?.click()
    },
  }
}
