import type { SupabaseClient } from '@supabase/supabase-js'

export type VoidSlipData = {
  // Định danh MỘT lần huỷ (bỏ → khôi phục → bỏ lại là hai lần): khoá chống in trùng của hàng đợi.
  eventKey: string
  menuItemId: string | null
  tableLabel: string
  itemName: string
  toppings: string[]
  quantity: number
  reason: string | null
  requestedByName: string | null
  decidedByName: string | null
  at: string
}

type RawVoidSlip = {
  store_id: string; event_key: string; table_label: string; item_name: string; toppings: string[]; quantity: number
  reason: string | null; requested_by_name: string | null; decided_by_name: string | null; at: string; menu_item_id: string | null
}

// transient=true: lỗi đọc tạm thời (mạng/DB), thử lại có thể in được; không có cờ = lỗi vĩnh viễn.
export type VoidSlipResult = { ok: true; slip: VoidSlipData } | { ok: false; error: string; transient?: true }

/**
 * Dữ liệu phiếu huỷ món (get_void_slip, mig 167; hàm tự kiểm quyền thu ngân). changeId null = bỏ cả dòng, có = lần
 * giảm số lượng. Dùng chung cho trang in trình duyệt, lúc xếp hàng và trang của phần mềm in; storeId do caller truyền.
 */
export async function loadVoidSlip(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  storeId: string,
  orderItemId: string,
  changeId: string | null,
): Promise<VoidSlipResult> {
  const { data, error } = await supabase.rpc('get_void_slip', { p_order_item_id: orderItemId, p_change_id: changeId })
  if (error) {
    // P0001 = RAISE EXCEPTION của hàm: câu tiếng Việt cho người dùng, thử lại cũng không khác.
    if (error.code === 'P0001') return { ok: false, error: error.message }
    console.error(`[void-slip ${orderItemId}] ${error.message}`)
    return { ok: false, error: 'Không đọc được phiếu huỷ món, thử lại', transient: true }
  }
  const raw = data as RawVoidSlip | null
  if (!raw || raw.store_id !== storeId) return { ok: false, error: 'Không tìm thấy phiếu huỷ của quán này.' }
  return {
    ok: true,
    slip: {
      eventKey: raw.event_key,
      menuItemId: raw.menu_item_id,
      tableLabel: raw.table_label,
      itemName: raw.item_name,
      toppings: raw.toppings,
      quantity: raw.quantity,
      reason: raw.reason,
      requestedByName: raw.requested_by_name,
      decidedByName: raw.decided_by_name,
      at: raw.at,
    },
  }
}
