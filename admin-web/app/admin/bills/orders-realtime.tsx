'use client'

import { useRouter } from 'next/navigation'
import { useRefreshOnChange } from '@/lib/use-refresh-on-change'

// Đơn / bill của quán đổi → router.refresh() để Server Component tải lại số liệu mới mà KHÔNG bắt chủ quán bấm F5.
// Giữ nguyên toàn bộ logic doanh thu ở page.tsx, đây chỉ là "cò" làm mới.
export default function OrdersRealtime({ storeId }: { storeId: string }) {
  const router = useRouter()
  useRefreshOnChange(storeId, 'don_hang', router)
  return null
}
