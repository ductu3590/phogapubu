'use client'

import { createContext, useContext, useEffect, useId } from 'react'

/** Khung Cài đặt chung cấp cho từng mục; null = khối đang nằm ngoài khung đó (vd. màn /mevo). */
export const UnsavedContext = createContext<((key: string, dirty: boolean) => void) | null>(null)

/** Báo khung Cài đặt chung: khối này còn thay đổi chưa lưu, để chấm cam ở danh mục và hỏi trước khi đóng hộp. */
export function useUnsaved(dirty: boolean) {
  const report = useContext(UnsavedContext)
  const key = useId()
  useEffect(() => {
    if (!report || !dirty) return
    report(key, true)
    return () => report(key, false)
  }, [report, key, dirty])
}
