'use server'

import { revalidatePath } from 'next/cache'
import { requireOperator } from '@/lib/auth/operator'
import { parseBillTemplate, type BillTemplate } from '@/lib/bill-template'
import { createClient } from '@/lib/supabase/server'

// Lưu mẫu hoá đơn — CHỈ chủ quán; quán lấy từ phiên đăng nhập. Ghi bằng client của phiên qua RPC save_bill_template
// (mig 169, kiểm lại quyền chủ quán). Lỗi trả {ok:false,error}, không ném (Next production giấu nội dung lỗi ném).
type Result = { ok: true } | { ok: false; error: string }
const fail = (error: string): Result => ({ ok: false, error })
const KHONG_LUU_DUOC = 'Không lưu được mẫu hoá đơn. Thử lại sau.'
const KHONG_XAC_NHAN_DUOC = 'Không xác nhận được tài khoản. Tải lại trang hoặc đăng nhập lại rồi thử.'

/** null = về mẫu gốc (xoá mẫu đã lưu). */
export async function saveBillTemplate(template: BillTemplate | null): Promise<Result> {
  let operator: Awaited<ReturnType<typeof requireOperator>>
  try {
    operator = await requireOperator()
  } catch (e) {
    console.error('[bill-template] không xác định được tài khoản:', e)
    return fail(KHONG_XAC_NHAN_DUOC)
  }
  if (operator.role !== 'store_owner' || !operator.storeId) return fail('Chỉ chủ quán mới sửa được mẫu hoá đơn')

  try {
    const supabase = await createClient()
    const { error } = await supabase.rpc('save_bill_template', {
      p_store_id: operator.storeId,
      // Dữ liệu từ trình duyệt: làm sạch trước khi ghi.
      p_layout: template === null ? null : parseBillTemplate(template),
    })
    if (error) {
      console.error(`[bill-template ${operator.storeId}] không lưu được:`, error.message)
      // P0001 = câu RAISE tiếng Việt của RPC; lỗi khác là tiếng Anh kỹ thuật, không đưa cho người dùng.
      return fail(error.code === 'P0001' ? error.message : KHONG_LUU_DUOC)
    }
  } catch (e) {
    console.error('[bill-template] không lưu được:', e)
    return fail(KHONG_LUU_DUOC)
  }
  revalidatePath('/admin/settings/bill-template')
  return { ok: true }
}
