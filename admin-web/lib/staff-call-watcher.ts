import type { createClient } from '@/lib/supabase/client'
import { readServiceRequests } from './pos-browser-reads'
import { serviceRequestLoader, type ServiceRequestLoaderOptions } from './service-request-queue'
import { watchStoreChanges } from './store-changes'

/** Chuông "Gọi nhân viên" của POS và màn nhân viên: khách bấm gọi thì cơ sở dữ liệu báo, màn đọc lại danh sách. */
export function watchStaffCalls({ client, ...options }: Omit<ServiceRequestLoaderOptions, 'load'> & {
  client: ReturnType<typeof createClient>
}) {
  const load = serviceRequestLoader({ ...options, load: () => readServiceRequests(client, options.storeId) })
  return watchStoreChanges({ client, storeId: options.storeId, topics: ['goi'], load: (_keys, stale) => load(stale) })
}
