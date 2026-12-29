'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { readPrintStatus, type PrintStatus } from '@/lib/pos-browser-reads'
import { watchStoreChanges } from '@/lib/store-changes'

// Máy in tắt không ghi gì vào cơ sở dữ liệu, chỉ thấy được qua giờ nó báo lần cuối → phải hỏi theo nhịp.
// Máy chủ coi là mất sau 30 giây im lặng, nên băng đỏ hiện chậm nhất khoảng 45 giây.
export const printStatusEveryMs = (status: PrintStatus | null) => status?.mode === 'agent' ? 15_000 : 60_000

// Trạng thái phần mềm in + phiếu lỗi cho băng đỏ POS. Đọc thẳng từ TRÌNH DUYỆT (không qua server action, xem
// lib/pos-browser-reads.ts). Phiếu lỗi thì cơ sở dữ liệu báo ngay. Lỗi đọc: giữ trạng thái cũ.
export function usePrintStatus(storeId: string): { status: PrintStatus | null; reload: () => Promise<void> } {
  const client = useMemo(() => createClient(), [])
  const [status, setStatus] = useState<PrintStatus | null>(null)
  const watch = useRef<ReturnType<typeof watchStoreChanges> | null>(null)
  const everyMs = printStatusEveryMs(status)

  useEffect(() => {
    const watcher = watch.current = watchStoreChanges({
      client, storeId, topics: ['in', 'so_do'], everyMs,
      load: async (_keys, stale) => {
        const res = await readPrintStatus(client, storeId)
        if (res.ok && !stale()) setStatus(res.status)
        return res.ok
      },
    })
    return () => watcher.dispose()
  }, [client, storeId, everyMs])

  const reload = useCallback(async () => { await watch.current?.refresh() }, [])
  return { status, reload }
}
