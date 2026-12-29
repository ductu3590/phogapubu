// Đổi hàng RPC đặt bàn (snake_case) → ReservationRow. Tách khỏi 'use server' để trình duyệt (POS đọc
// định kỳ bằng client Supabase) và server action dùng CHUNG một bản đổi.
import type { StaffReservedTable } from './actions/staff-reservations'
import type { ReservationRow, ReservationStatus } from '@/lib/actions/reservations'
import type { PreorderSnapshot, ReservationPreorderRow } from '@/lib/actions/reservation-preorders'
import type { ReservationCustomerCallTask } from '@/lib/actions/reservation-customer-calls'

export type ReservationRpcRow = {
  reservation_id: string
  store_id: string
  status: ReservationStatus
  customer_name: string
  customer_phone: string
  party_size: number
  arrival_at: string
  note: string | null
  requested_arrival_at: string | null
  requested_party_size: number | null
  change_note: string | null
  created_at: string
  updated_at: string
  table_ids?: string[]
  table_numbers?: string[]
  suggested_table_count?: number
  planning_hold_minutes?: number
  session_id?: string | null
  session_closed?: boolean
  already?: boolean
  reminder_snoozed_until?: string | null
  reminder_snoozed_by?: string | null
}

// DB đánh dấu "khách điều chỉnh lịch" bằng requested_arrival_at có giá trị, còn status GIỮ NGUYÊN pending/confirmed
// (request_reservation_change mig 065 không đổi status; resolve_reservation_change mig 054 còn bắt status phải là
// pending/confirmed) — khớp cờ has_change_request trong customer_reservation_json. Không RPC nào ghi status
// 'change_requested', nên UI suy ra ở đây để POS + trang Đặt bàn báo "Điều chỉnh" và hiện nút duyệt.
function effectiveStatus(row: ReservationRpcRow): ReservationStatus {
  if (row.requested_arrival_at && (row.status === 'pending' || row.status === 'confirmed')) return 'change_requested'
  return row.status
}

export function toReservationRow(row: ReservationRpcRow): ReservationRow {
  return {
    reservationId: row.reservation_id,
    storeId: row.store_id,
    status: effectiveStatus(row),
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    partySize: row.party_size,
    arrivalAt: row.arrival_at,
    note: row.note,
    requestedArrivalAt: row.requested_arrival_at,
    requestedPartySize: row.requested_party_size,
    changeNote: row.change_note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    tableIds: row.table_ids ?? [],
    tableNumbers: row.table_numbers ?? [],
    suggestedTableCount: row.suggested_table_count ?? 0,
    planningHoldMinutes: row.planning_hold_minutes ?? 0,
    sessionId: row.session_id ?? null,
    sessionClosed: row.session_closed === true,
    already: row.already ?? false,
    reminderSnoozedUntil: row.reminder_snoozed_until ?? null,
    reminderSnoozedBy: row.reminder_snoozed_by ?? null,
  }
}

export type PreorderRpcRow = {
  order_id: string; reservation_id: string; customer_name: string; customer_phone: string
  party_size: number; arrival_at: string; reservation_status: string; order_status: string
  revision: number; released_revision: number; needs_print: boolean; needs_review: boolean
  waste_review_required: boolean; total_amount: number; current_snapshot: PreorderSnapshot
  released_snapshot: PreorderSnapshot | null; table_numbers: string[]; created_at: string
}

export function toPreorderRow(r: PreorderRpcRow): ReservationPreorderRow {
  return {
    orderId: r.order_id, reservationId: r.reservation_id, customerName: r.customer_name, customerPhone: r.customer_phone,
    partySize: r.party_size, arrivalAt: r.arrival_at, reservationStatus: r.reservation_status, orderStatus: r.order_status,
    revision: r.revision, releasedRevision: r.released_revision, needsPrint: r.needs_print, needsReview: r.needs_review,
    wasteReviewRequired: r.waste_review_required, totalAmount: r.total_amount, currentSnapshot: r.current_snapshot,
    releasedSnapshot: r.released_snapshot, tableNumbers: r.table_numbers ?? [], createdAt: r.created_at,
  }
}

export function toCustomerCallTask(row: Record<string, unknown>): ReservationCustomerCallTask {
  return {
    taskId: String(row.task_id), reservationId: String(row.reservation_id), customerName: String(row.customer_name),
    customerPhone: String(row.customer_phone), partySize: Number(row.party_size), arrivalAt: String(row.arrival_at),
    dueAt: String(row.due_at), createdAt: String(row.created_at),
  }
}

export function toStaffReservedTables(data: unknown): StaffReservedTable[] {
  return (Array.isArray(data) ? data as Array<Record<string, unknown>> : []).map((r) => ({
    tableId: String(r.table_id),
    reservationId: String(r.reservation_id),
    customerName: String(r.customer_name ?? ''),
    partySize: Number(r.party_size ?? 0),
    arrivalAt: String(r.arrival_at),
    holdEndsAt: String(r.hold_ends_at),
  }))
}
