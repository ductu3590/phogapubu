'use client'

import { createContext, type RefObject } from 'react'

/** Nhận việc "đóng hộp thật" để làm sau khi người dùng đồng ý bỏ thay đổi. */
export type CloseGuard = (proceed: () => void) => void

/**
 * Màn nằm trong hộp thoại cấu hình (ConfigDialog) đặt chốt vào đây khi còn thay đổi chưa lưu: bấm X, Esc hoặc nền tối thì
 * hộp giao lại cho màn đó hỏi trước, không tự đóng. null = màn đang là trang riêng, không nằm trong hộp.
 */
export const ConfigCloseGuardContext = createContext<RefObject<CloseGuard | null> | null>(null)
