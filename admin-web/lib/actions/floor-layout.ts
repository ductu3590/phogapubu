'use server'

import { createClient } from '@/lib/supabase/server'
import { requirePosOperatorStoreId, requireStoreOwnerStoreId } from '@/lib/auth/operator'
import type { FloorSnapshot } from '@/lib/area-layout'
import { FLOOR_SAVE_UNSURE, parseFloorSnapshot } from '@/lib/floor-canvas'
import { addItemsRpcFailure } from '@/lib/pos-add-items'

export type FloorResult = { ok: true; snapshot: FloorSnapshot } | { ok: false; error: string }

// Xem sơ đồ: chủ quán + thu ngân (PA-2). Lưu sơ đồ bên dưới vẫn chỉ chủ quán.
export async function loadFloorLayout(): Promise<FloorResult> {
  try {
    await requirePosOperatorStoreId()
    const supabase = await createClient()
    const { data, error } = await supabase.rpc('pos_get_floor_layout')
    if (error) return { ok: false, error: `Không tải được sơ đồ: ${error.message}` }
    if (!data) return { ok: false, error: 'Không tìm thấy sơ đồ của quán' }
    return { ok: true, snapshot: parseFloorSnapshot(data) }
  } catch {
    return { ok: false, error: 'Không tải được sơ đồ. Kiểm tra kết nối và quyền chủ quán, quản lý hoặc thu ngân.' }
  }
}

/** Lưu cả sơ đồ dưới dạng mặt sàn chung (mig 163): toạ độ chung mọi khu + vạch kẻ. */
export async function saveFloorCanvas(snapshot: Omit<FloorSnapshot, 'mode'>): Promise<FloorResult> {
  try {
    await requireStoreOwnerStoreId()
    const supabase = await createClient()
    const { data, error } = await supabase.rpc('pos_save_floor_canvas', {
      p_version: snapshot.version,
      p_areas: snapshot.areas,
      p_tables: snapshot.tables.map(t => ({ id: t.id, area_id: t.area_id, pos_x: t.pos_x, pos_y: t.pos_y })),
      p_lines: snapshot.lines,
    })
    // Web mới gặp máy chủ chưa có mig 163: nói rõ thay vì hiện câu tiếng Anh của PostgREST.
    if (error?.code === 'PGRST202') return { ok: false, error: 'Máy chủ chưa được cập nhật để lưu sơ đồ này. Báo MEVO rồi thử lại sau.' }
    // Rớt mạng giữa máy chủ web và cơ sở dữ liệu: supabase-js TRẢ lỗi mã rỗng chứ không ném.
    if (error) return { ok: false, error: addItemsRpcFailure(error).uncertain ? FLOOR_SAVE_UNSURE : error.message }
    return { ok: true, snapshot: parseFloorSnapshot(data) }
  } catch {
    return { ok: false, error: FLOOR_SAVE_UNSURE }
  }
}
