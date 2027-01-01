'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { readStaffPreorders } from '@/lib/pos-browser-reads'
import { RESERVATION_RELOAD_MS } from '@/lib/reservation-queue-watcher'
import type { StaffPreorder } from '@/lib/staff-preorders'
import { watchStoreChanges } from '@/lib/store-changes'
import { createClient } from '@/lib/supabase/client'

type State = { rows: StaffPreorder[] | null; error: string | null; now: number }
type Value = State & { enabled: boolean }

export const StaffPreordersContext = createContext<Value>({ enabled: false, rows: null, error: null, now: 0 })
export const useStaffPreorders = () => useContext(StaffPreordersContext)

/** Một bộ nghe cho cả số đếm trên thanh tab lẫn trang Đặt trước. Quán không nhận đặt bàn thì không đọc gì. */
export default function StaffPreordersProvider({ storeId, enabled, children }: { storeId: string; enabled: boolean; children: ReactNode }) {
  const [state, setState] = useState<State>({ rows: null, error: null, now: 0 })

  useEffect(() => {
    if (!enabled) return
    const client = createClient()
    const watcher = watchStoreChanges({
      client, storeId,
      // so_do: đổi tên bàn. Phút đếm ngược trôi theo giờ nên còn đọc lại mỗi phút.
      topics: ['dat_ban', 'dat_mon', 'so_do'], everyMs: RESERVATION_RELOAD_MS,
      load: async (_keys, stale) => {
        const r = await readStaffPreorders(client, storeId)
        if (stale()) return
        const now = Date.now()
        // Lỗi thì giữ danh sách cũ trên màn, chỉ báo thêm.
        setState((old) => (r.ok ? { rows: r.rows, error: null, now } : { rows: old.rows, error: r.error, now }))
        return r.ok || r.missing
      },
    })
    return () => watcher.dispose()
  }, [storeId, enabled])

  return <StaffPreordersContext.Provider value={{ ...state, enabled }}>{children}</StaffPreordersContext.Provider>
}
