import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { hasSupabaseSessionCookie } from '@/lib/auth/session-cookie'
import { isInAppNavigation } from '@/lib/auth/in-app-navigation'
import { passwordGateRedirect, mustChangePassword } from '@/lib/auth/password-gate'
import { adminPathAllowed, canEnterAdmin, canEnterStaffArea, homeForRole, parseOperatorRow, type OperatorRole } from '@/lib/auth/roles'

export async function proxy(request: NextRequest) {
  // Landing mevo.vn (2026-10-23): "/" là trang giới thiệu tĩnh, KHÔNG gọi Supabase để tải nhanh.
  // Người đã đăng nhập (có cookie phiên) vẫn được chuyển về /admin như trước — bookmark "mevo.vn" của
  // chủ quán/thu ngân không bị kẹt ở landing. sitemap/robots cũng đi thẳng. Mọi URL khu quản lý giữ nguyên.
  const path = request.nextUrl.pathname
  if (path === '/') {
    return hasSupabaseSessionCookie(request.cookies.getAll())
      ? NextResponse.redirect(new URL('/admin', request.url))
      : NextResponse.next()
  }
  if (path === '/sitemap.xml' || path === '/robots.txt') return NextResponse.next()
  // /print/agent/<jobId>?t=<token>: phần mềm in ở quầy mở trang này KHÔNG có cookie đăng nhập. Đi thẳng, không
  // getUser (đỡ 1 chặng mạng mỗi phiếu); lớp bảo vệ duy nhất là token trang in kiểm trong page.tsx.
  if (path.startsWith('/print/agent/')) return NextResponse.next()

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          )
        },
      },
    },
  )

  // Server action (header Next-Action) và request của điều hướng mềm / tải sẵn trong /admin, /staff KHÔNG
  // cần cổng redirect theo role: layout /admin, /mevo, /staff tự kiểm quyền (requireOperatorOrRedirect…)
  // và RLS là lớp khoá thật. Bỏ bước tra mevo_operators cho chúng → mỗi request bớt 1 chặng tới Supabase
  // (2026-10-04: proxy tốn 300–1700ms MỖI request khi mở hộp thoại cấu hình).
  // 2026-11-16: với chúng cũng KHÔNG gọi getUser (một chuyến mạng tới máy chủ Auth mà kết quả không dùng): getSession
  // chỉ đọc cookie và CHỈ gọi mạng khi token sắp hết hạn để làm mới — vẫn giữ việc làm mới phiên ở proxy (Server
  // Component không ghi được cookie). Xác thực thật nằm ở loadOperator (getUser) + RLS.
  // 2026-12-28: Next 16 XOÁ header `rsc` trước khi gọi proxy (next/dist/server/web/adapter.js) nên điều kiện cũ
  // `headers.get('rsc') === '1'` không bao giờ đúng → mỗi lần bấm vẫn mất 2 chặng Singapore↔Mumbai (~170ms). Nhận lượt
  // chuyển trang bằng `sec-fetch-dest` (lib/auth/in-app-navigation.ts). Khu /mevo vẫn kiểm đầy đủ.
  if (request.headers.has('next-action') || isInAppNavigation(request.method, path, request.headers)) {
    await supabase.auth.getSession()
    return supabaseResponse
  }

  // Tải trang cứng: làm mới phiên + xác thực (bắt buộc — đừng xoá), dùng cho cổng redirect theo vai bên dưới.
  const { data: { user } } = await supabase.auth.getUser()

  const isAdminRoute = request.nextUrl.pathname.startsWith('/admin')
  const isMevoRoute = request.nextUrl.pathname.startsWith('/mevo')
  const isStaffRoute = request.nextUrl.pathname.startsWith('/staff')
  const isLoginPage = request.nextUrl.pathname === '/login'

  // Bắt đổi mật khẩu lần đầu (YG 2026-11-12): còn cờ app_metadata.must_change_password thì mở trang vận hành / /login
  // đều về trang đổi mật khẩu. Cờ đọc từ getUser ở trên (bản mới nhất, không tốn thêm chặng mạng). Request
  // next-action / RSC đã bỏ qua ở trên → guard dùng chung (lib/auth/operator.ts) chặn tiếp phần đó.
  const gate = user ? passwordGateRedirect(path, mustChangePassword(user.app_metadata)) : null
  if (gate) return NextResponse.redirect(new URL(gate, request.url))

  // Role-aware routing (Onboarding Cockpit + Staff Assisted Ordering): mevo_operators.role
  // quyết định /admin, /mevo hay /staff. RLS mới là lớp khoá thật — đây chỉ là cổng UX redirect sớm.
  let role: OperatorRole | null = null
  if (user && (isAdminRoute || isMevoRoute || isStaffRoute || isLoginPage)) {
    const { data: op } = await supabase
      .from('mevo_operators')
      .select('role, store_id, is_active')
      .eq('user_id', user.id)
      .maybeSingle()
    // Nhân viên bị vô hiệu hoá (is_active=false) coi như không có role → bị đẩy về /login.
    role = parseOperatorRow(op)?.role ?? null
  }

  // Đích đúng theo role — dùng cho cả redirect khỏi khu sai lẫn khỏi /login (luật ở lib/auth/roles.ts).
  const homeFor = (r: OperatorRole | null): string | null => (r ? homeForRole(r) : null)

  // Không phải operator (đã đăng nhập nhưng không có role) → /login kèm cờ báo lỗi.
  const toLogin = () => {
    const url = new URL('/login', request.url)
    if (user && !role) url.searchParams.set('error', 'not_operator')
    return NextResponse.redirect(url)
  }

  // /admin — chủ quán + thu ngân (PA-2) + quản lý (mig 116). Thu ngân / quản lý chỉ vào POS / Hoá đơn / Đặt bàn /
  // Thực đơn (Tạm hết) / Tài khoản / Báo cáo / Công nợ / Kho / Thu chi (CASHIER_/MANAGER_ADMIN_PATHS); trang khác
  // (Cài đặt, Nhân viên, Bàn & QR, Ưu đãi, Bếp…) → về POS. Staff/superadmin → đúng khu của họ (không dead-end ở /login).
  if (isAdminRoute && (!canEnterAdmin(role) || !adminPathAllowed(role as OperatorRole, request.nextUrl.pathname))) {
    const home = homeFor(role)
    return home ? NextResponse.redirect(new URL(home, request.url)) : toLogin()
  }

  // /mevo — chỉ superadmin.
  if (isMevoRoute && role !== 'mevo_superadmin') {
    const home = homeFor(role)
    return home ? NextResponse.redirect(new URL(home, request.url)) : toLogin()
  }

  // /staff — nhân viên, chủ quán (hỗ trợ/test), thu ngân, quản lý (gọi món hộ). Hoá đơn 80mm nay in ở /print/bill
  // (URL cũ /staff/tables/print chỉ còn chuyển hướng sang đó). Superadmin → /mevo.
  if (isStaffRoute && !canEnterStaffArea(role)) {
    const home = homeFor(role)
    return home ? NextResponse.redirect(new URL(home, request.url)) : toLogin()
  }

  // Đã đăng nhập và có role mà vào /login → về đúng khu (KHÔNG bounce non-operator, tránh vòng lặp).
  if (isLoginPage && role) {
    return NextResponse.redirect(new URL(homeFor(role)!, request.url))
  }

  return supabaseResponse
}

export const config = {
  // Chạy proxy trên mọi route, trừ static files
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
}
