import { requireAdminPageOrRedirect } from '@/lib/auth/operator'
import { loadVoidSlip } from '@/lib/print/load-void-slip'
import { createClient } from '@/lib/supabase/server'
import { PrintFailed } from '../print-failed'
import PrintVoid from './void-slip'

// Phiếu huỷ món 80mm ở chế độ trình duyệt. URL chỉ mang mã món (`item`) và mã lần giảm số lượng (`change`).
export default async function PrintVoidPage({
  searchParams,
}: {
  searchParams: Promise<{ item?: string; change?: string; reprint?: string }>
}) {
  const operator = await requireAdminPageOrRedirect('pos')

  const { item, change, reprint } = await searchParams
  if (!item) return <PrintFailed message="Thiếu mã món." />

  const res = await loadVoidSlip(await createClient(), operator.storeId, item, change || null)
  if (!res.ok) return <PrintFailed message={res.error} />

  return <PrintVoid slip={res.slip} reprint={reprint === '1'} />
}
