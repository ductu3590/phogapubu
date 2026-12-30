import { requireStaffAreaOrRedirect } from '@/lib/auth/operator'
import { getSessionsBill } from '@/lib/actions/table-session'
import { loadBillQr } from '@/lib/print/load-bill-qr'
import { loadBillTemplate } from '@/lib/print/load-bill-template'
import { createClient } from '@/lib/supabase/server'
import PrintBill from './print-bill'

// Trang in hoá đơn 80mm. Route /print/bill nằm ngoài khung /staff, nạp vào iframe ẩn bằng printInPlace, in qua máy in đã cài trên PC quầy
// (print CSS, không đụng ESC/POS — quán đã có sẵn máy in nối PC).
// Tiền lấy từ RPC get_sessions_bill, KHÔNG nhận số từ client.
export default async function PrintBillPage({
  searchParams,
}: {
  searchParams: Promise<{ ids?: string }>
}) {
  const operator = await requireStaffAreaOrRedirect()
  const { ids } = await searchParams
  const sessionIds = (ids ?? '').split(',').filter(Boolean)

  // Đọc mẫu chạy cùng lúc với bill và QR, không nối đuôi (loadBillTemplate không bao giờ ném).
  const template = loadBillTemplate(await createClient(), operator.storeId)
  const res = await getSessionsBill(sessionIds)
  if (!res.ok) {
    return (
      <div className="p-6 text-sm text-red-600">
        Không lấy được hoá đơn: {res.error}
      </div>
    )
  }

  const qr = await loadBillQr(sessionIds)
  return <PrintBill bill={res.bill} qr={qr} template={await template} />
}
