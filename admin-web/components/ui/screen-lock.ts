'use client'

import { createContext } from 'react'

/**
 * Màn khoá PIN đang che trang? `PosLockProvider` (components/pos-lock.tsx) cấp; ngoài khu /admin luôn là false.
 * Để riêng file này vì pos-lock dùng Dialog, mà Dialog cần biết đang khoá: showModal lúc khoá sẽ nằm TRÊN màn khoá.
 */
export const ScreenLockContext = createContext(false)
