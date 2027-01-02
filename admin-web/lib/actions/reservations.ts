'use server'

import { requireOperator } from '@/lib/auth/operator'
import { createClient } from '@/lib/supabase/server'
import { toReservationRow, type ReservationRpcRow } from '@/lib/reservation-rows'
import { isPosRole } from '@/lib/auth/roles'
import { toReservationHistoryRows, type ReservationHistoryRow, type ReservationHistoryRpcRow } from '@/lib/reservation-history'

export type ReservationStatus =
  | 'pending'
  | 'confirmed'
  | 'rejected'
  | 'change_requested'
  | 'cancelled_by_customer'
  | 'cancelled_by_store'
  | 'arrived'
  | 'completed'
  | 'no_show'

export type ReservationRow = {
  reservationId: string
  storeId: string
  status: ReservationStatus
  customerName: string
  customerPhone: string
  partySize: number
  arrivalAt: string
  note: string | null
  requestedArrivalAt: string | null
  requestedPartySize: number | null
  changeNote: string | null
  createdAt: string
  updatedAt: string
  tableIds: string[]
  tableNumbers: string[]
  suggestedTableCount: number
  planningHoldMinutes: number
  sessionId: string | null
  /** Bill gắn với lượt đặt đã đóng (mig 103). Đã đến + bill đóng = lượt đã xong, kể cả đóng vì Bỏ bàn / hết hạn. */
  sessionClosed?: boolean
  already: boolean
  reminderSnoozedUntil: string | null
  reminderSnoozedBy: string | null
}

export type ReservationQueueRange = {
  recentSince: string
  futureUntil: string
}

export type ManualReservationInput = {
  customerName: string
  customerPhone: string
  partySize: number
  arrivalAt: string
  note: string | null
  reason: string
  zaloUserId: string | null
}

export type ReservationResult =
  | { ok: true; reservation: ReservationRow }
  | { ok: false; error: string }

export type ListReservationsResult =
  | { ok: true; reservations: ReservationRow[] }
  | { ok: false; error: string }

export type SnoozeReservationResult =
  | { ok: true; updatedCount: number; reminderSnoozedUntil: string }
  | { ok: false; error: string }


async function ownerClient() {
  try {
    const operator = await requireOperator()
    if (!isPosRole(operator.role)) {
      return { supabase: null, storeId: null, error: 'Chỉ chủ quán, quản lý hoặc thu ngân được xử lý đặt bàn' }
    }
    return { supabase: await createClient(), storeId: operator.storeId as string, error: null }
  } catch (error) {
    return {
      supabase: null,
      storeId: null,
      error: error instanceof Error ? error.message : 'Không có quyền xử lý đặt bàn',
    }
  }
}

function rpcResult(data: unknown): ReservationResult {
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'Dữ liệu phản hồi đặt bàn không hợp lệ' }
  }
  return { ok: true, reservation: toReservationRow(data as ReservationRpcRow) }
}

export async function listReservationQueue(
  range: ReservationQueueRange,
): Promise<ListReservationsResult> {
  const { supabase, storeId, error } = await ownerClient()
  if (!supabase || !storeId) return { ok: false, error: error ?? 'Không có quyền xử lý đặt bàn' }

  const { data, error: rpcError } = await supabase.rpc('list_reservation_queue', {
    p_store_id: storeId,
    p_recent_since: range.recentSince,
    p_future_until: range.futureUntil,
  })
  if (rpcError) return { ok: false, error: rpcError.message }
  if (!Array.isArray(data)) return { ok: false, error: 'Dữ liệu phản hồi đặt bàn không hợp lệ' }
  return { ok: true, reservations: data.map((row) => toReservationRow(row as ReservationRpcRow)) }
}

/** Lịch sử đặt bàn từ `sinceIso` (mig 103): lượt đã kết thúc + lượt đã đến mà bill đã đóng. */
export async function listReservationHistory(
  sinceIso: string,
): Promise<{ ok: true; rows: ReservationHistoryRow[] } | { ok: false; error: string }> {
  const { supabase, storeId, error } = await ownerClient()
  if (!supabase || !storeId) return { ok: false, error: error ?? 'Không có quyền xử lý đặt bàn' }

  const { data, error: rpcError } = await supabase.rpc('list_reservation_history', {
    p_store_id: storeId,
    p_since: sinceIso,
  })
  if (rpcError) return { ok: false, error: rpcError.message }
  if (!Array.isArray(data)) return { ok: false, error: 'Dữ liệu lịch sử đặt bàn không hợp lệ' }
  return { ok: true, rows: toReservationHistoryRows(data as ReservationHistoryRpcRow[]) }
}

export async function createManualReservation(
  input: ManualReservationInput,
): Promise<ReservationResult> {
  const { supabase, storeId, error } = await ownerClient()
  if (!supabase || !storeId) return { ok: false, error: error ?? 'Không có quyền xử lý đặt bàn' }

  const { data, error: rpcError } = await supabase.rpc('create_manual_reservation', {
    p_store_id: storeId,
    p_payload: {
      customer_name: input.customerName,
      customer_phone: input.customerPhone,
      party_size: input.partySize,
      arrival_at: input.arrivalAt,
      note: input.note,
      reason: input.reason,
      zalo_user_id: input.zaloUserId,
    },
  })
  if (rpcError) return { ok: false, error: rpcError.message }
  return rpcResult(data)
}

export async function confirmReservation(
  reservationId: string,
  tableIds: string[],
  note: string | null = null,
): Promise<ReservationResult> {
  const { supabase, error } = await ownerClient()
  if (!supabase) return { ok: false, error: error ?? 'Không có quyền xử lý đặt bàn' }

  const { data, error: rpcError } = await supabase.rpc('confirm_reservation', {
    p_reservation_id: reservationId,
    p_table_ids: tableIds,
    p_note: note,
  })
  if (rpcError) return { ok: false, error: rpcError.message }
  return rpcResult(data)
}

export async function rejectReservation(
  reservationId: string,
  reason: string | null = null,
): Promise<ReservationResult> {
  const { supabase, error } = await ownerClient()
  if (!supabase) return { ok: false, error: error ?? 'Không có quyền xử lý đặt bàn' }

  const { data, error: rpcError } = await supabase.rpc('reject_reservation', {
    p_reservation_id: reservationId,
    p_reason: reason,
  })
  if (rpcError) return { ok: false, error: rpcError.message }
  return rpcResult(data)
}

export async function arriveReservation(reservationId: string): Promise<ReservationResult> {
  const { supabase, error } = await ownerClient()
  if (!supabase) return { ok: false, error: error ?? 'Không có quyền xử lý đặt bàn' }

  const { data, error: rpcError } = await supabase.rpc('arrive_reservation', {
    p_reservation_id: reservationId,
  })
  if (rpcError) return { ok: false, error: rpcError.message }
  return rpcResult(data)
}

export async function markReservationNoShow(
  reservationId: string,
  note: string | null = null,
): Promise<ReservationResult> {
  const { supabase, error } = await ownerClient()
  if (!supabase) return { ok: false, error: error ?? 'Không có quyền xử lý đặt bàn' }

  const { data, error: rpcError } = await supabase.rpc('mark_reservation_no_show', {
    p_reservation_id: reservationId,
    p_note: note,
  })
  if (rpcError) return { ok: false, error: rpcError.message }
  return rpcResult(data)
}

export async function cancelStoreReservation(
  reservationId: string,
  reason: string,
): Promise<ReservationResult> {
  const { supabase, error } = await ownerClient()
  if (!supabase) return { ok: false, error: error ?? 'Không có quyền xử lý đặt bàn' }

  const { data, error: rpcError } = await supabase.rpc('cancel_store_reservation', {
    p_reservation_id: reservationId,
    p_reason: reason,
  })
  if (rpcError) return { ok: false, error: rpcError.message }
  return rpcResult(data)
}

export async function resolveReservationChange(
  reservationId: string,
  accept: boolean,
  tableIds: string[] | null = null,
  note: string | null = null,
): Promise<ReservationResult> {
  const { supabase, error } = await ownerClient()
  if (!supabase) return { ok: false, error: error ?? 'Không có quyền xử lý đặt bàn' }

  const { data, error: rpcError } = await supabase.rpc('resolve_reservation_change', {
    p_reservation_id: reservationId,
    p_accept: accept,
    p_table_ids: tableIds,
    p_note: note,
  })
  if (rpcError) return { ok: false, error: rpcError.message }
  return rpcResult(data)
}

export async function rescheduleReservation(
  reservationId: string,
  arrivalAt: string,
  partySize: number,
  tableIds: string[] | null,
  note: string,
): Promise<ReservationResult> {
  const { supabase, error } = await ownerClient()
  if (!supabase) return { ok: false, error: error ?? 'Không có quyền xử lý đặt bàn' }

  const { data, error: rpcError } = await supabase.rpc('reschedule_reservation', {
    p_reservation_id: reservationId,
    p_arrival_at: arrivalAt,
    p_party_size: partySize,
    p_table_ids: tableIds,
    p_note: note,
  })
  if (rpcError) return { ok: false, error: rpcError.message }
  return rpcResult(data)
}

/**
 * Chỉ chuyển bàn của khách đặt chưa đến (mig 175): giờ hẹn và số khách do server giữ nguyên.
 * `tableIds` là bàn người bấm đang nhìn thấy; khác bàn thật thì server từ chối.
 */
export async function moveReservationTables(
  reservation: { reservationId: string; tableIds: string[] },
  toTableIds: string[],
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { supabase, error } = await ownerClient()
  if (!supabase) return { ok: false, error: error ?? 'Không có quyền xử lý đặt bàn' }

  const { error: rpcError } = await supabase.rpc('move_reservation_tables', {
    p_reservation_id: reservation.reservationId,
    p_expected: reservation.tableIds,
    p_table_ids: toTableIds,
  })
  return rpcError ? { ok: false, error: rpcError.message } : { ok: true }
}

/** Hai khách đặt chưa đến đổi trọn bộ bàn cho nhau (mig 175): đổi cả hai hoặc không đổi gì. `tableIds` như trên. */
export async function swapReservationTables(
  a: { reservationId: string; tableIds: string[] },
  b: { reservationId: string; tableIds: string[] },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { supabase, error } = await ownerClient()
  if (!supabase) return { ok: false, error: error ?? 'Không có quyền xử lý đặt bàn' }

  const { error: rpcError } = await supabase.rpc('swap_reservation_tables', {
    p_reservation_a: a.reservationId,
    p_reservation_b: b.reservationId,
    p_expected_a: a.tableIds,
    p_expected_b: b.tableIds,
  })
  return rpcError ? { ok: false, error: rpcError.message } : { ok: true }
}

export async function snoozeReservationReminders(
  reservationIds: string[],
  minutes: number,
): Promise<SnoozeReservationResult> {
  const { supabase, error } = await ownerClient()
  if (!supabase) return { ok: false, error: error ?? 'Không có quyền xử lý đặt bàn' }

  const { data, error: rpcError } = await supabase.rpc('snooze_reservation_reminders', {
    p_reservation_ids: reservationIds,
    p_minutes: minutes,
  })
  if (rpcError) return { ok: false, error: rpcError.message }
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'Dữ liệu phản hồi Snooze không hợp lệ' }
  }

  const row = data as { updated_count?: unknown; reminder_snoozed_until?: unknown }
  if (typeof row.updated_count !== 'number' || typeof row.reminder_snoozed_until !== 'string') {
    return { ok: false, error: 'Dữ liệu phản hồi Snooze không hợp lệ' }
  }
  return {
    ok: true,
    updatedCount: row.updated_count,
    reminderSnoozedUntil: row.reminder_snoozed_until,
  }
}
