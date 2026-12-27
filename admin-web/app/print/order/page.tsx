import { requireAdminPageOrRedirect } from '@/lib/auth/operator'
import { createClient } from '@/lib/supabase/server'
import { loadOrderSlip } from '@/lib/print/load-order-slip'
import { asReprint } from '@/lib/print/order-slip-view'
import { PrintFailed } from '../print-failed'
import PrintOrder from './print-order'

// Hai liên cho MỘT đơn khách vừa gọi: phiếu bếp + phiếu bàn (có giá, có ô tick); slip=kitchen chỉ in phiếu bếp.
// Số liệu đọc thẳng từ DB qua phiên đăng nhập của chủ quán — RLS auth_read_orders (mig 019)
// đã khoá theo đúng quán, và KHÔNG nhận bất kỳ con số nào từ query string.
export default async function PrintOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; job?: string; slip?: string; reprint?: string }>
}) {
  const operator = await requireAdminPageOrRedirect('pos')

  const { id, job, slip, reprint } = await searchParams
  if (!id && !job) return <PrintFailed message="Thiếu mã đơn." />

  const supabase = await createClient()
  const res = await loadOrderSlip(supabase, operator.storeId, job ? { preorderJobId: job } : { orderId: id as string })
  if (!res.ok) return <PrintFailed message={res.error} />
  if (res.slip.items.length === 0) return <PrintFailed message="Đơn không còn món để in" />

  return <PrintOrder slip={reprint === '1' ? asReprint(res.slip) : res.slip} kitchenOnly={!job && slip === 'kitchen'} />
}
