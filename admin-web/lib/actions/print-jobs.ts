'use server'

import { requireOperator } from '@/lib/auth/operator'
import { isPosRole } from '@/lib/auth/roles'
import { loadBusinessDayStart } from '@/lib/actions/bills-report'
import { businessToday, clampReportDate } from '@/lib/daily-report'
import { createAdminClient, createClient } from '@/lib/supabase/server'
import { loadOrderSlip } from '@/lib/print/load-order-slip'
import { loadVoidSlip } from '@/lib/print/load-void-slip'
import { planDocumentJob, planOrderJobs, planVoidJob, type PlannedJob } from '@/lib/print/print-plan'
import { parseCashShiftReport } from '@/lib/cash-shift'
import { shiftReportPrintable } from '@/lib/cash-shift'
import { AGENT_KINDS, PRINT_AGENT_MODE_OFF_ERROR, type PrintRequest } from '@/lib/print/print-request'

type Result = { ok: true; queued: number } | { ok: false; error: string }
const fail = (error: string): Result => ({ ok: false, error })

const vnDate = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`

// Trạm của món: menu_items → menu_categories.print_station_id (lọc store_id). Trạm đã xoá / chưa gán / món đã xoá
// khỏi menu thì không có trong kết quả → caller rơi về trạm bếp mặc định NGAY LÚC TẠO JOB (RPC poll không tự chuyển).
async function loadItemStations(
  admin: ReturnType<typeof createAdminClient>,
  storeId: string,
  stationNames: Record<string, string>,
  menuItemIds: (string | null)[],
): Promise<{ ok: true; stationOf: Map<string, string> } | { ok: false; error: string }> {
  const stationOf = new Map<string, string>()
  const itemIds = [...new Set(menuItemIds.filter((x): x is string => !!x))]
  if (itemIds.length === 0) return { ok: true, stationOf }
  const { data: mi, error: miErr } = await admin
    .from('menu_items').select('id, category_id').eq('store_id', storeId).in('id', itemIds)
  if (miErr) return { ok: false, error: miErr.message }
  const items = (mi ?? []) as Array<{ id: string; category_id: string | null }>
  const catIds = [...new Set(items.map((m) => m.category_id).filter((x): x is string => !!x))]
  if (catIds.length === 0) return { ok: true, stationOf }
  const { data: cats, error: cErr } = await admin
    .from('menu_categories').select('id, print_station_id').eq('store_id', storeId).in('id', catIds)
  if (cErr) return { ok: false, error: cErr.message }
  const stationOfCat = new Map<string, string>()
  for (const c of (cats ?? []) as Array<{ id: string; print_station_id: string | null }>) {
    if (c.print_station_id && stationNames[c.print_station_id]) stationOfCat.set(c.id, c.print_station_id)
  }
  for (const m of items) {
    const sid = m.category_id ? stationOfCat.get(m.category_id) : undefined
    if (sid) stationOf.set(m.id, sid)
  }
  return { ok: true, stationOf }
}

// Xếp phiếu vào hàng đợi cho phần mềm in ở quầy (chế độ `agent`). Server action: PHẢI tự kiểm quyền và
// lọc store_id ở mọi truy vấn admin (createAdminClient bỏ qua RLS). Lỗi người dùng trả {ok:false}, không ném
// (Next production giấu nội dung lỗi ném).
export async function enqueuePrint(req: PrintRequest): Promise<Result> {
  try {
    const operator = await requireOperator()
    if (!operator.storeId) return fail('Tài khoản không thuộc quán nào')
    const storeId = operator.storeId

    // Nhân viên phục vụ chỉ in được hoá đơn (màn chốt bàn); đơn, đặt trước, báo cáo là việc thu ngân/chủ quán.
    const posRole = isPosRole(operator.role)
    if (!posRole && req.kind !== 'bill') return fail('Bạn không có quyền in phiếu này')

    const supabase = await createClient()
    const { data: mode, error: modeErr } = await supabase.rpc('get_print_mode')
    if (modeErr) return fail(modeErr.message)
    if (mode !== 'agent') return fail(PRINT_AGENT_MODE_OFF_ERROR)
    if (!AGENT_KINDS.has(req.kind)) return fail('Loại phiếu này chưa in qua phần mềm in được')

    const admin = createAdminClient()
    const { data: stationRows, error: stErr } = await admin
      .from('print_stations')
      .select('id, name, is_pos, is_default_kitchen')
      .eq('store_id', storeId)
    if (stErr) return fail(stErr.message)
    const stations = (stationRows ?? []) as Array<{ id: string; name: string; is_pos: boolean; is_default_kitchen: boolean }>
    const pos = stations.find((s) => s.is_pos)
    const kitchen = stations.find((s) => s.is_default_kitchen)
    if (!pos || !kitchen) return fail('Chưa cài trạm in: vào Cài đặt → In ấn để tạo trạm Quầy và Bếp')
    const stationNames = Object.fromEntries(stations.map((s) => [s.id, s.name]))

    let planned: PlannedJob[]
    if (req.kind === 'order' || req.kind === 'preorder_job') {
      // Dựng request sạch {kind, id, slip, reprint} (không lưu req thô từ client) và kiểm kiểu chuỗi
      const rawId = req.kind === 'order' ? req.orderId : req.jobId
      if (typeof rawId !== 'string' || rawId.trim() === '') return fail('Thiếu mã phiếu cần in')
      const cleaned: PrintRequest =
        req.kind === 'order'
          ? { kind: 'order', orderId: rawId, ...(req.slip === 'kitchen' ? { slip: 'kitchen' as const } : {}), ...(req.reprint === true ? { reprint: true } : {}) }
          : { kind: 'preorder_job', jobId: rawId, ...(req.reprint === true ? { reprint: true } : {}) }
      const source = req.kind === 'order' ? { orderId: rawId } : { preorderJobId: rawId }
      const sourceKey = req.kind === 'order' ? `order:${rawId}` : `preorder:${rawId}`
      // Đọc đơn bằng phiên đăng nhập (RLS + auth.uid() cho get_reservation_preorder_print_job), lọc storeId
      const loaded = await loadOrderSlip(supabase, storeId, source)
      if (!loaded.ok) return fail(loaded.error)
      const slip = loaded.slip
      if (slip.items.length === 0) return fail('Đơn không còn món để in')

      const itemStations = await loadItemStations(admin, storeId, stationNames, slip.items.map((i) => i.menuItemId))
      if (!itemStations.ok) return fail(itemStations.error)

      planned = planOrderJobs({
        request: cleaned,
        sourceKey,
        items: slip.items.map((i) => ({ key: i.key, stationId: i.menuItemId ? itemStations.stationOf.get(i.menuItemId) ?? null : null })),
        posStationId: pos.id,
        defaultKitchenStationId: kitchen.id,
        stationNames,
        tableLabel: slip.tableLabel,
        reprintToken: cleaned.reprint ? crypto.randomUUID() : null,
        kitchenOnly: cleaned.kind === 'order' && cleaned.slip === 'kitchen',
      })
      if (planned.length === 0) return fail('Đơn không còn món để in')
    } else if (req.kind === 'void_slip') {
      const { orderItemId, changeId } = req
      if (typeof orderItemId !== 'string' || orderItemId.trim() === '') return fail('Thiếu mã món huỷ')
      if (changeId !== null && (typeof changeId !== 'string' || changeId.trim() === '')) return fail('Mã lần sửa số lượng không hợp lệ')
      const cleaned: PrintRequest = { kind: 'void_slip', orderItemId, changeId, ...(req.reprint === true ? { reprint: true } : {}) }
      const loaded = await loadVoidSlip(supabase, storeId, orderItemId, changeId)
      if (!loaded.ok) return fail(loaded.error)
      const { menuItemId, tableLabel, itemName, quantity, eventKey } = loaded.slip
      const itemStations = await loadItemStations(admin, storeId, stationNames, [menuItemId])
      if (!itemStations.ok) return fail(itemStations.error)
      planned = [planVoidJob(
        cleaned,
        (menuItemId && itemStations.stationOf.get(menuItemId)) || kitchen.id,
        `Phiếu huỷ món · ${tableLabel} · ${itemName} ×${quantity}`,
        eventKey,
        cleaned.reprint ? crypto.randomUUID() : null,
      )]
    } else if (req.kind === 'bill') {
      const ids = [...new Set(req.sessionIds.filter(Boolean))]
      if (ids.length === 0) return fail('Thiếu phiên để in hoá đơn')
      // Mọi phiên phải thuộc quán này, nếu không từ chối cả lệnh
      const { data: owned, error: sErr } = await admin
        .from('table_sessions').select('id').eq('store_id', storeId).in('id', ids)
      if (sErr) return fail(sErr.message)
      if ((owned ?? []).length !== ids.length) return fail('Không tìm thấy phiên của quán này')
      // Lưu bản đã làm sạch (không trùng, không rỗng), không lưu req thô từ client
      const cleaned: PrintRequest = { kind: 'bill', sessionIds: ids }
      planned = [planDocumentJob(cleaned, pos.id, ids.length > 1 ? `Hoá đơn tổng · ${ids.length} mâm` : 'Hoá đơn', crypto.randomUUID())]
    } else if (req.kind === 'day_report') {
      // Cùng luật với trang in trình duyệt nhưng từ chối chứ không tự sửa: ngày không tồn tại hoặc sau NGÀY KINH
      // DOANH hiện tại của quán. Quán 05:00 lúc 01:00 sáng vẫn đang ở ngày hôm trước, ngày lịch mới bị từ chối.
      const today = businessToday(await loadBusinessDayStart(storeId), new Date())
      if (clampReportDate(req.date, today) !== req.date) return fail('Ngày báo cáo không hợp lệ')
      const cleaned: PrintRequest = { kind: 'day_report', date: req.date }
      planned = [planDocumentJob(cleaned, pos.id, `Báo cáo cuối ngày · ${vnDate(req.date)}`, crypto.randomUUID())]
    } else if (req.kind === 'shift_report') {
      if (typeof req.shiftId !== 'string' || req.shiftId.trim() === '') return fail('Thiếu mã ca')
      // Đọc bằng phiên đăng nhập: get_cash_shift_report tự kiểm quyền (thu ngân chỉ xem ca của mình). Chỉ xếp hàng
      // ca ĐÃ ĐÓNG của đúng quán; trang in agent còn kiểm lại lần nữa lúc vẽ.
      const { data, error: shiftErr } = await supabase.rpc('get_cash_shift_report', { p_shift_id: req.shiftId })
      if (shiftErr) return fail(shiftErr.message)
      const shift = parseCashShiftReport(data)
      if (!shift || shift.storeId !== storeId) return fail('Không tìm thấy ca của quán này')
      if (shift.status !== 'closed') return fail('Ca chưa kết, chưa có phiếu bàn giao')
      if (!shiftReportPrintable(shift)) return fail('Phiếu ca thiếu số tiền đã chốt, không in được')
      const cleaned: PrintRequest = { kind: 'shift_report', shiftId: req.shiftId }
      planned = [planDocumentJob(cleaned, pos.id, 'Phiếu bàn giao ca', crypto.randomUUID())]
    } else {
      return fail('Loại phiếu này chưa in qua phần mềm in được')
    }

    const rows = planned.map((j) => ({
      store_id: storeId,
      station_id: j.stationId,
      kind: j.kind,
      ref: j.ref,
      dedupe_key: j.dedupeKey,
      created_by: operator.userId,
    }))
    // Một lệnh cho cả đơn nên nguyên tử; trùng khoá (đã xếp hàng rồi) thì bỏ qua, không lỗi.
    const { data: inserted, error } = await admin
      .from('print_jobs')
      .upsert(rows, { onConflict: 'store_id,dedupe_key', ignoreDuplicates: true })
      .select('id')
    if (error) return fail(error.message)
    return { ok: true, queued: (inserted ?? []).length }
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'Không xếp được phiếu in')
  }
}

type SimpleResult = { ok: true } | { ok: false; error: string }

// Bấm "In lại" ở băng báo lỗi POS: RPC tự kiểm quyền (thu ngân/chủ quán đúng quán) và tạo job mới có chữ IN LẠI.
export async function retryPrintJob(jobId: string): Promise<SimpleResult> {
  return callJobRpc('retry_print_job', jobId)
}

// "In bằng trình duyệt" xong thì bỏ qua phiếu lỗi (dismiss) để băng đỏ gỡ xuống.
export async function markPrintedInBrowser(jobId: string): Promise<SimpleResult> {
  return callJobRpc('dismiss_print_job', jobId)
}

// "Bỏ qua tất cả": đánh dấu đã xử lý hàng loạt, KHÔNG in. RPC tự kiểm quyền + quán cho từng phiếu.
export async function dismissPrintJobs(jobIds: string[]): Promise<SimpleResult> {
  if (!Array.isArray(jobIds) || jobIds.length === 0 || jobIds.length > 100) return { ok: false, error: 'Danh sách phiếu không hợp lệ' }
  const results = await Promise.all(jobIds.map((id) => callJobRpc('dismiss_print_job', id)))
  return results.find((r) => !r.ok) ?? { ok: true }
}

async function callJobRpc(fn: 'retry_print_job' | 'dismiss_print_job', jobId: string): Promise<SimpleResult> {
  if (typeof jobId !== 'string' || jobId.trim() === '') return { ok: false, error: 'Thiếu mã phiếu' }
  try {
    const supabase = await createClient()
    const { data, error } = await supabase.rpc(fn, { p_job_id: jobId })
    if (error) return { ok: false, error: error.message }
    const r = (data ?? {}) as { ok?: boolean; error?: string }
    if (r.ok === false) return { ok: false, error: r.error ?? 'Không thực hiện được' }
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Không thực hiện được' }
  }
}
