'use client'

import { useEffect } from 'react'
import { watchStoreChanges, type ChangeTopic } from './store-changes'
import { createClient } from './supabase/client'

const TOPICS = { don_hang: ['phien', 'don'], thuc_don: ['thuc_don'] } satisfies Record<string, ChangeTopic[]>

/** Dựng lại trang tối đa mỗi giây một lần: giờ đông đơn đổi liên tục, mỗi lần dựng là nhiều lượt đọc ở server. */
const REST_MS = 1_000

/** Trang do Server Component dựng: có thay đổi thì router.refresh(). Trang vừa dựng xong nên không tải lần đầu. */
export function useRefreshOnChange(storeId: string, what: keyof typeof TOPICS, router: { refresh: () => void }) {
  useEffect(() => {
    const watcher = watchStoreChanges({
      client: createClient(), storeId, topics: TOPICS[what], loadOnStart: false, everyMs: null,
      load: async () => {
        router.refresh()
        await new Promise((done) => setTimeout(done, REST_MS))
      },
    })
    return () => watcher.dispose()
  }, [storeId, what, router])
}
