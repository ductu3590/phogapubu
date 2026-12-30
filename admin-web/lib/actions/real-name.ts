'use server'

import { createAdminClient, createClient } from '@/lib/supabase/server'
import { requireOperator, signedInEmail } from '@/lib/auth/operator'
import { parseRealName } from '@/lib/auth/real-name'

/** Nhân viên tự đặt họ tên của CHÍNH MÌNH. TRẢ {ok,error}, không ném (Next production giấu nội dung lỗi ném). */
export async function saveMyRealName(value: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const operator = await requireOperator()
    if (operator.role === 'mevo_superadmin') return { ok: false, error: 'Tài khoản này không thuộc quán nào' }
    const parsed = parseRealName(value, await signedInEmail())
    if (!parsed.ok) return parsed

    // Người dùng không có quyền ghi mevo_operators (bảng phân quyền) nên phải qua service role: chỉ sửa đúng một cột,
    // đúng dòng của người đang đăng nhập.
    const { data, error } = await createAdminClient()
      .from('mevo_operators')
      .update({ display_name: parsed.name })
      .eq('user_id', operator.userId)
      .eq('store_id', operator.storeId)
      .select('user_id')
    if (error || !data?.length) {
      console.warn(error)
      return { ok: false, error: 'Không lưu được, thử lại sau' }
    }
    // Báo cáo và mục Tài khoản đọc tên ở hồ sơ đăng nhập. Hỏng bước này thì POS vẫn có tên đúng.
    const { error: profileError } = await (await createClient()).auth.updateUser({ data: { full_name: parsed.name } })
    if (profileError) console.warn(profileError)
    return { ok: true }
  } catch (e) {
    console.warn(e)
    return { ok: false, error: 'Không lưu được, tải lại trang rồi thử lại' }
  }
}
