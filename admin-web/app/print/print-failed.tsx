'use client'

import { useEffect } from 'react'

// Trang in không có gì để in: hiện lỗi thay vì tờ trắng. Trang thường nạp trong iframe ẩn (printInPlace) nên
// người bấm không thấy → báo bằng hộp thoại.
export function PrintFailed({ message }: { message: string }) {
  useEffect(() => {
    if (window.parent !== window) window.alert(message)
  }, [message])

  return <p role="alert" className="p-6 text-sm text-red-600">{message}</p>
}
