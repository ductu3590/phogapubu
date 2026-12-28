import { requireAdminPageOrRedirect, signedInName } from '@/lib/auth/operator'
import { ROLE_LABEL } from '@/lib/auth/roles'
import { loadBillsReport, resolveReportDay } from '@/lib/actions/bills-report'
import { createClient } from '@/lib/supabase/server'
import { ErrorState } from '@/components/ui/feedback'
import BillsReportView from './bills-report-view'
import OrdersRealtime from './orders-realtime'
import BillsTabs from './bills-tabs'
import { loadCashShiftList } from '@/lib/actions/cash-shift-reads'
import type { CashShiftListItem } from '@/lib/cash-shift'

// "Hoá đơn & Báo cáo" (bản Stitch A04) — thay 2 trang Đơn hàng + Báo cáo ngày (xoá ở A04-4, 2026-10-13).
// Mọi con số lấy nguyên từ RPC get_bills_report; trang này chỉ hiển thị. Theo NGÀY KINH DOANH của quán (ca làm việc: để sau).
// Dùng chung cho trang đầy đủ (page.tsx) và bản hộp thoại đè lên POS (@modal/(.)bills): `inModal` quyết định cách
// đổi ngày — xem ReportDatePicker.
export default async function BillsScreen({ searchParams, inModal }: { searchParams: Promise<{ date?: string }>; inModal: boolean }) {
  const operator = await requireAdminPageOrRedirect('pos')

  const now = new Date()
  const { date: rawDate } = await searchParams
  const supabase = await createClient()
  // Như trang Đơn hàng cũ: lazy-quét huỷ đơn khách tự đặt online bỏ dở > 30'. RPC chỉ cho chủ quán; lỗi không chặn trang.
  // Chạy cùng lúc với câu hỏi ngày kinh doanh (2026-12-28) nhưng vẫn XONG TRƯỚC báo cáo, để báo cáo không tính đơn vừa huỷ.
  const [{ date, today: todayDate, isToday }] = await Promise.all([
    resolveReportDay(rawDate, now),
    operator.role === 'store_owner'
      ? supabase.rpc('sweep_abandoned_orders', { p_store_id: operator.storeId }).then(() => {}, () => {})
      : Promise.resolve(),
  ])
  const [res, viewerName, shiftList] = await Promise.all([
    loadBillsReport(date),
    // Lấy lại từ lần kiểm phiên ở trên, không gọi getUser thêm.
    signedInName(),
    // Tab Ca (mig 122): lỗi (vd. Vercel lên trước migration) coi như quán chưa dùng ca — không làm hỏng báo cáo.
    loadCashShiftList(operator.storeId)
      .then((r) => (r.ok ? r : { required: false, shifts: [] as CashShiftListItem[] }))
      .catch(() => ({ required: false, shifts: [] as CashShiftListItem[] })),
  ])
  const viewer = `${viewerName ?? 'Không rõ'} · ${ROLE_LABEL[operator.role]}`

  const title = new Date(`${date}T00:00:00+07:00`).toLocaleDateString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric',
  })

  return (
    <div className="flex-1 overflow-y-auto bg-background">
      {/* Tự làm mới khi có đơn / thanh toán thay đổi — không bắt F5. */}
      <OrdersRealtime storeId={operator.storeId} channelKey="admin-bills" />
      <div className="mx-auto w-full max-w-7xl p-4 md:p-6">
        <BillsTabs showShifts={shiftList.required || shiftList.shifts.length > 0} shifts={shiftList.shifts}>
        {res.ok ? (
          <BillsReportView
            report={res.report}
            date={date}
            maxDate={todayDate}
            today={isToday}
            dateTitle={title}
            viewer={viewer}
            updatedAt={now.toISOString()}
            canManage={operator.role === 'store_owner'}
            inModal={inModal}
          />
        ) : (
          <ErrorState title="Không tải được báo cáo" reason={res.error} />
        )}
        </BillsTabs>
      </div>
    </div>
  )
}
