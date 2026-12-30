import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { isBackOfficeRole, isPosRole, parseOperatorRow } from './roles'
import { CHANGE_PASSWORD_PATH, MUST_CHANGE_PASSWORD_ERROR, mustChangePassword } from './password-gate'
import { jwtSubject } from './jwt-subject'
import { isPlaceholderName } from './real-name'

export type Operator =
  | { userId: string; role: 'mevo_superadmin'; storeId: null }
  | { userId: string; role: 'store_owner'; storeId: string }
  | { userId: string; role: 'store_staff'; storeId: string }
  | { userId: string; role: 'store_cashier'; storeId: string }
  | { userId: string; role: 'store_manager'; storeId: string }

// Người mở được trang /admin (đã loại phục vụ + superadmin, luôn có storeId).
export type AdminPageOperator = { userId: string; role: 'store_owner' | 'store_cashier' | 'store_manager'; storeId: string }

// cache(): MỘT lần hỏi phiên + quyền cho mỗi request. Layout, page, vỏ hộp thoại cấu hình và các
// hàm con đều gọi requireOperator… — trước đây mỗi lần là 2 chặng mạng tới Supabase (getUser + bảng
// mevo_operators), cộng dồn thành ~1 giây mỗi lần mở trang cấu hình (2026-10-04).
// mustChangePassword: cờ app_metadata (lib/auth/password-gate.ts) đọc từ getUser (bản mới nhất ở máy chủ Auth).
// 2026-11-16: getUser (xác thực ở máy chủ Auth) và câu hỏi mevo_operators chạy SONG SONG thay vì nối tiếp — bớt một
// chặng mạng mỗi lần mở trang. Id để hỏi trước lấy từ token trong cookie (getSession chỉ đọc cookie, không gọi mạng khi
// token còn hạn; jwtSubject không xác thực). Bản ghi quyền chỉ được dùng khi id đó TRÙNG id getUser đã xác thực;
// lệch (token lạ / bị sửa) thì hỏi lại theo id đã xác thực. RLS mevo_operators (operator_read_self) vẫn là lớp khoá.
const loadOperator = cache(async function loadOperator(): Promise<
  { user: { id: string; email: string | null; fullName: string | null }; op: { role: string; store_id: string | null; display_name: string | null }; mustChangePassword: boolean } | null
> {
  const supabase = await createClient()
  const readOperator = (userId: string) => Promise.resolve(supabase
    .from('mevo_operators')
    .select('role, store_id, is_active, display_name')
    .eq('user_id', userId)
    .maybeSingle())
  const { data: { session } } = await supabase.auth.getSession()
  const guessedId = jwtSubject(session?.access_token)
  const [{ data: { user } }, guessed] = await Promise.all([
    supabase.auth.getUser(),
    guessedId ? readOperator(guessedId) : Promise.resolve(null),
  ])
  if (!user) return null

  const { data: op } = guessed && guessedId === user.id ? guessed : await readOperator(user.id)
  // Nhân viên đã bị vô hiệu hoá (is_active=false) coi như không có quyền vận hành.
  if (!op || op.is_active === false) return null

  const fullName = (user.user_metadata as { full_name?: unknown } | undefined)?.full_name
  return { user: { id: user.id, email: user.email ?? null, fullName: typeof fullName === 'string' && fullName.trim() ? fullName.trim() : null }, op, mustChangePassword: mustChangePassword(user.app_metadata) }
})

/** Email người đang đăng nhập (đã xác thực) — dùng lại kết quả loadOperator trong cùng request, KHÔNG gọi getUser thêm.
 *  Gọi sau requireXxx (khi đó chắc chắn đã có người dùng). */
export async function signedInEmail(): Promise<string | null> {
  return (await loadOperator())?.user.email ?? null
}

/** Tên người đang đăng nhập (chưa đặt tên thì email) — cũng dùng lại loadOperator, KHÔNG gọi getUser thêm. */
export async function signedInName(): Promise<string | null> {
  const user = (await loadOperator())?.user
  return user?.fullName ?? user?.email ?? null
}

/** Tên mà POS và màn nhân viên ghi cho người đang đăng nhập (display_name). Dùng lại loadOperator. */
export async function signedInDisplayName(): Promise<string | null> {
  return (await loadOperator())?.op.display_name?.trim() || null
}

/** Có phải hỏi họ tên thật không (phục vụ, thu ngân, quản lý còn để "Nhân viên 1", "NV1"…). Chủ quán không hỏi: POS ghi
 *  "Chủ quán" là đủ rõ. Dùng lại loadOperator, KHÔNG gọi mạng thêm. */
export async function realNameQuestion(): Promise<{ needed: boolean; suggestion: string; email: string | null }> {
  const loaded = await loadOperator()
  const email = loaded?.user.email ?? null
  const role = loaded?.op.role
  const asks = role === 'store_staff' || role === 'store_cashier' || role === 'store_manager'
  const fullName = loaded?.user.fullName ?? ''
  return {
    needed: asks && isPlaceholderName(loaded?.op.display_name, email),
    suggestion: isPlaceholderName(fullName, email) ? '' : fullName,
    email,
  }
}

function toOperator(userId: string, op: { role: string; store_id: string | null }): Operator | null {
  // Luật vai trò ở MỘT chỗ (lib/auth/roles.ts). is_active đã lọc ở loadOperator.
  const parsed = parseOperatorRow({ ...op, is_active: true })
  if (!parsed) return null
  return { userId, role: parsed.role, storeId: parsed.storeId } as Operator
}

// Dùng trong Server Component (page.tsx/layout.tsx) — redirect thay vì throw.
export async function requireOperatorOrRedirect(): Promise<Operator> {
  const loaded = await loadOperator()
  if (!loaded) redirect('/login?error=not_operator')
  const operator = toOperator(loaded.user.id, loaded.op)
  if (!operator) redirect('/login?error=not_operator')
  // Còn cờ bắt đổi mật khẩu → mọi trang vận hành (layout /admin, /staff, /mevo, trang in) dừng ở đây. Proxy bỏ qua
  // request RSC (điều hướng mềm) nên chặn ở proxy là chưa đủ.
  if (loaded.mustChangePassword) redirect(CHANGE_PASSWORD_PATH)
  return operator
}

// Dùng trong Server Action — throw (action không redirect được khi gọi từ Client Component).
export async function requireOperator(): Promise<Operator> {
  const loaded = await loadOperator()
  if (!loaded) throw new Error('Tài khoản chưa được cấp quyền vận hành')
  const operator = toOperator(loaded.user.id, loaded.op)
  if (!operator) throw new Error('Tài khoản chưa được cấp quyền vận hành')
  // Server action: proxy KHÔNG chặn request next-action (quyết định 2026-10-04) → từ chối ở đây. Mọi requireXxx
  // (chủ quán / POS / hậu cần / superadmin) đi qua hàm này.
  if (loaded.mustChangePassword) throw new Error(MUST_CHANGE_PASSWORD_ERROR)
  return operator
}

// Dùng trong action/page CHỈ dành cho /admin — fail closed nếu không phải store_owner.
export async function requireStoreOwnerStoreId(): Promise<string> {
  const operator = await requireOperator()
  if (operator.role !== 'store_owner') throw new Error('Chỉ chủ quán mới thao tác được ở đây')
  return operator.storeId
}

// Thao tác POS / đặt bàn / báo cáo / bật tắt Tạm hết (PA-2): chủ quán, thu ngân HOẶC quản lý (mig 116).
// Giữ nguyên chữ thông báo lỗi cũ (UI + test đang so chuỗi).
// Chỉ để báo lỗi đẹp — RPC kiểm lại bằng is_store_pos_operator.
export async function requirePosOperatorStoreId(): Promise<string> {
  const operator = await requireOperator()
  if (!isPosRole(operator.role)) throw new Error('Chỉ chủ quán hoặc thu ngân mới thao tác được ở đây')
  return operator.storeId as string
}

// Hậu cần (kho, sổ thu chi, huỷ trả nợ, báo cáo tài chính): chủ quán HOẶC quản lý. Module KHO/CA/NO/BC bọc
// try/catch rồi trả { ok: false, error }. RPC kiểm lại bằng is_store_back_office.
export async function requireBackOfficeStoreId(): Promise<string> {
  const operator = await requireOperator()
  if (!isBackOfficeRole(operator.role)) throw new Error('Chỉ chủ quán hoặc quản lý mới thao tác được ở đây')
  return operator.storeId as string
}

// Trang /admin:
//   'owner'       = chỉ chủ quán (thu ngân, quản lý bị đưa về POS);
//   'back_office' = chủ quán + quản lý (thu ngân về POS);
//   'pos'         = chủ quán + thu ngân + quản lý.
// Trang thu ngân được XEM (Kho, Thu chi, Công nợ, Báo cáo) dùng 'pos' rồi ẩn nút ghi theo vai; 'back_office' chỉ cho
// trang mà CHỈ chủ quán + quản lý được mở.
export async function requireAdminPageOrRedirect(
  area: 'owner' | 'pos' | 'back_office',
): Promise<AdminPageOperator> {
  const operator = await requireOperatorOrRedirect()
  if (operator.role === 'mevo_superadmin') redirect('/mevo')
  if (operator.role === 'store_staff') redirect('/staff/order')
  if (area === 'owner' && operator.role !== 'store_owner') redirect('/admin/pos')
  if (area === 'back_office' && !isBackOfficeRole(operator.role)) redirect('/admin/pos')
  return operator as AdminPageOperator
}

// Dùng trong layout khu /staff — cho phép store_staff, store_owner (vào để hỗ trợ/test), store_cashier
// (trang in hoá đơn 80mm nằm ở /print/bill — POS + Báo cáo mở nó) và store_manager (gọi món hộ).
// Superadmin bị đẩy về /mevo; không operator → /login. Trả về operator (đã loại superadmin, luôn có storeId).
export async function requireStaffAreaOrRedirect(): Promise<
  { userId: string; role: 'store_owner' | 'store_staff' | 'store_cashier' | 'store_manager'; storeId: string }
> {
  const operator = await requireOperatorOrRedirect()
  if (operator.role === 'mevo_superadmin') redirect('/mevo')
  return operator
}

// Dùng trong action/page CHỈ dành cho /mevo — fail closed nếu không phải superadmin MEVO.
export async function requireSuperadmin(): Promise<Extract<Operator, { role: 'mevo_superadmin' }>> {
  const operator = await requireOperator()
  if (operator.role !== 'mevo_superadmin') throw new Error('Chỉ MEVO superadmin mới thao tác được ở đây')
  return operator
}
