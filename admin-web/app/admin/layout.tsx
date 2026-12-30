import { realNameQuestion, requireAdminPageOrRedirect, signedInEmail } from '@/lib/auth/operator'
import { createClient } from '@/lib/supabase/server'
import SignOutButton from '@/components/sign-out-button'
import { IconRailShell } from '@/components/ui/icon-rail-shell'
import BellStyleSync from '@/components/bell-style-sync'
import RealNamePrompt from '@/components/real-name-prompt'
import RevisitRefresh from '@/components/revisit-refresh'
import { PosLockProvider } from '@/components/pos-lock'
import { ROLE_LABEL } from '@/lib/auth/roles'
import { adminBottomItems, adminRailItems } from './admin-nav'

// `modal` = slot @modal: trang cấu hình mở thành hộp thoại đè lên trang đang mở (Pha 4 ST-3).
export default async function AdminLayout({ children, modal }: { children: React.ReactNode; modal: React.ReactNode }) {
  // Chủ quán + thu ngân (PA-2) + quản lý (mig 116). Superadmin / nhân viên phục vụ lỡ vào → đưa về đúng khu của họ.
  const operator = await requireAdminPageOrRedirect('pos')

  const supabase = await createClient()
  // Email lấy lại từ lần kiểm phiên ở trên (cùng request) — không gọi getUser thêm một chặng mạng (2026-11-16).
  const user = { id: operator.userId, email: await signedInEmail() }

  const [storeResult, workflowResult] = await Promise.all([
    supabase.from('stores').select('name, bell_style').eq('id', operator.storeId).single(),
    supabase.rpc('get_public_store_workflow', { p_store_id: operator.storeId }),
  ])
  const storeName = storeResult.data?.name ?? 'Quán của tôi'
  const workflow = workflowResult.data as { reservations_enabled?: unknown; kitchen_release_policy?: unknown } | null
  const reservationsEnabled = workflow?.reservations_enabled === true
  // Quán thu ngân xác nhận rồi in phiếu (Bảo Lương) không dùng màn bếp → ẩn mục Bếp.
  const kitchenEnabled = workflow?.kitchen_release_policy !== 'pos_confirmation'

  // Khung Stitch P01: rail icon từ 768px, dưới đó thanh trên + ngăn kéo menu.
  return (
    <PosLockProvider userId={user?.id ?? ''} userLabel={user?.email}>
      <IconRailShell
        brand={{ initial: 'M', title: storeName, subtitle: `MEVO · ${ROLE_LABEL[operator.role]}` }}
        items={adminRailItems(kitchenEnabled, reservationsEnabled, operator.role)}
        bottomItems={adminBottomItems(operator.role)}
        signOut
        userEmail={user?.email}
        footer={
          <div className="space-y-1">
            {user?.email ? <p className="truncate px-3 text-[13px] text-muted">{user.email}</p> : null}
            <SignOutButton variant="row" email={user?.email} />
          </div>
        }
      >
        <div className="flex h-full min-h-0 flex-col">{children}</div>
        <BellStyleSync style={storeResult.data?.bell_style as string | undefined} />
        <RevisitRefresh />
        <RealNamePrompt {...await realNameQuestion()} />
        {modal}
      </IconRailShell>
    </PosLockProvider>
  )
}
