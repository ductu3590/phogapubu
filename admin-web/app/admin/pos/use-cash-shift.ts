'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { readCashShiftState } from '@/lib/pos-browser-reads'
import { watchStoreChanges } from '@/lib/store-changes'
import type { CashShiftState } from '@/lib/cash-shift'

/**
 * Trạng thái ca của POS (mig 122): đọc khi vào trang, khi ca / phiếu thu chi / cài đặt quán đổi — thẳng từ trình duyệt,
 * không qua server action (xem lib/pos-browser-reads.ts). Đọc lỗi thì GIỮ state cũ (mất mạng không làm nút ca biến
 * mất); chưa đọc được lần nào (vd. Vercel lên trước migration, RPC chưa có) thì state null và POS như hôm nay.
 */
export function useCashShift(storeId: string): { state: CashShiftState | null; reload: () => void } {
  const client = useMemo(() => createClient(), [])
  const [state, setState] = useState<CashShiftState | null>(null)
  const watch = useRef<ReturnType<typeof watchStoreChanges> | null>(null)

  useEffect(() => {
    const watcher = watch.current = watchStoreChanges({
      client, storeId, topics: ['ca', 'so_do'],
      load: async (_keys, stale) => {
        const res = await readCashShiftState(client, storeId)
        if (res.ok && !stale()) setState(res.state)
        return res.ok
      },
    })
    return () => watcher.dispose()
  }, [client, storeId])

  const reload = useCallback(() => { void watch.current?.refresh() }, [])
  return { state, reload }
}
