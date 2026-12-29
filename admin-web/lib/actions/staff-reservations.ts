'use server'

import { requireOperator } from '@/lib/auth/operator'
import { toStaffReservedTables } from '@/lib/reservation-rows'
import { createClient } from '@/lib/supabase/server'

// Bàn đã có khách đặt trước sắp đến — cho màn nhân viên (mig 084). Chỉ đọc; nhân viên và chủ quán
// đều gọi được, RPC tự khoá theo quán của người gọi.
export type StaffReservedTable = {
  tableId: string
  reservationId: string
  customerName: string
  partySize: number
  arrivalAt: string
  holdEndsAt: string
}

export async function listStaffUpcomingReservedTables(): Promise<
  { ok: true; rows: StaffReservedTable[] } | { ok: false; error: string }
> {
  const operator = await requireOperator()
  if (operator.role !== 'store_owner' && operator.role !== 'store_staff' && operator.role !== 'store_cashier' && operator.role !== 'store_manager') return { ok: false, error: 'Không có quyền' }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('list_staff_upcoming_reserved_tables', { p_store_id: operator.storeId })
  if (error) return { ok: false, error: error.message }
  return { ok: true, rows: toStaffReservedTables(data) }
}
