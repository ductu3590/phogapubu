'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { readPrintStatus, type PrintStatus } from '@/lib/pos-browser-reads'
import { watchStoreChanges } from '@/lib/store-changes'

// Máy in tắt không ghi gì vào cơ sở dữ liệu, chỉ thấy được qua giờ nó báo lần cuối → phải hỏi theo nhịp.
const EVERY_MS = 60_000
/** Đang mất máy in: hỏi dày hơn để băng đỏ tắt sớm khi máy in chạy lại. */
const OFFLINE_EVERY_MS = 15_000

// Trạng thái phần mềm in + phiếu lỗi cho băng đỏ POS. Đọc thẳng từ TRÌNH DUYỆT (không qua server action, xem
// lib/pos-browser-reads.ts). Phiếu lỗi thì cơ sở dữ liệu báo ngay. Lỗi đọc: giữ trạng thái cũ.
export function usePrintStatus(storeId: string): { status: PrintStatus | null; reload: () => Promise<void> } {
  const client = useMemo(() => createClient(), [])
  const [status, setStatus] = useState<PrintStatus | null>(null)
  const watch = useRef<ReturnType<typeof watchStoreChanges> | null>(null)
  const offline = status?.mode === 'agent' && !status.agent_online

  useEffect(() => {
    const watcher = watch.current = watchStoreChanges({
      client, storeId, topics: ['in', 'so_do'], everyMs: offline ? OFFLINE_EVERY_MS : EVERY_MS,
      load: async (_keys, stale) => {
        const res = await readPrintStatus(client, storeId)
        if (res.ok && !stale()) setStatus(res.status)
        return res.ok
      },
    })
    return () => watcher.dispose()
  }, [client, storeId, offline])

  const reload = useCallback(async () => { await watch.current?.refresh() }, [])
  return { status, reload }
}
