'use client'

import { useEffect, useMemo, useState, type ComponentProps } from 'react'
import Link from 'next/link'
import { createNavIntent } from '@/lib/nav-intent'

/**
 * <Link> tải sẵn cả nội dung trang khi rê chuột / vừa chạm vào nút (lib/nav-intent.ts), bấm là hiện ngay. Dùng cho nút
 * chuyển mục (thanh icon, tab Cài đặt). Đang ở chính trang đó (`aria-current`) thì không tải sẵn.
 * Lúc `next dev` Next tắt tải sẵn → chỉ thấy tác dụng ở bản build.
 */
export default function IntentLink(props: Omit<ComponentProps<typeof Link>, 'prefetch' | 'onMouseEnter' | 'onMouseLeave' | 'onTouchStart' | 'onTouchEnd' | 'onTouchCancel'>) {
  const [active, setActive] = useState(false)
  const intent = useMemo(() => createNavIntent(setActive), [])
  useEffect(() => () => intent.cancel(), [intent])
  const current = props['aria-current'] === 'page'
  return (
    <Link
      {...props}
      prefetch={active && !current ? true : null}
      onMouseEnter={intent.hover}
      onMouseLeave={intent.cancel}
      onTouchStart={intent.touch}
      onTouchEnd={intent.cancel}
      onTouchCancel={intent.cancel}
      onClick={(e) => { intent.cancel(); props.onClick?.(e) }}
    />
  )
}
