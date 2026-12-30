'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import Link from '@/components/ui/intent-link'
import { usePathname } from 'next/navigation'
import { CalendarDays, HandCoins, Package, ReceiptText, QrCode, Settings, ShieldCheck, Ticket, Users, UtensilsCrossed, Wallet, X } from 'lucide-react'
import { IconButton } from '@/components/ui/button'
import { useBackdropDismiss } from '@/components/ui/use-backdrop-dismiss'
import { cn } from '@/lib/utils'
import { ConfigCloseGuardContext, type CloseGuard } from './config-close-guard'
import type { OperatorRole } from '@/lib/auth/roles'

// Hộp thoại quản trị đè lên POS — bản Stitch A01–A05 (Pha 4 ST-3, 2026-10-03).
// Mở bằng intercepting route (app/admin/@modal/(.)<trang>): bấm link trong ứng dụng thì trang cấu hình
// hiện trong hộp thoại, trang đang mở phía sau (POS) KHÔNG bị gỡ — đơn mới, chuông vẫn chạy.
// Mở thẳng URL / F5 thì ra trang đầy đủ như cũ (Next không chặn khi tải cứng).
// 2026-10-13: mục hằng ngày (Đặt bàn, Món, Hoá đơn…) nằm trên thanh icon dọc (admin-nav.tsx); hộp
// thoại chừa thanh đó ra (md:left-[76px]) nên bấm icon là chuyển mục ngay. Riêng nhóm ⚙ Cài đặt còn hàng
// tab: Cài đặt chung · Sơ đồ bàn & QR · Nhân viên · Ưu đãi & Vòng quay · Bảo mật.
// 2026-11-16: Báo cáo KHÔNG có ở đây (bỏ @modal/(.)reports) → bấm là mở trang riêng /admin/reports.

export const CONFIG_TABS = [
  { href: '/admin/reservations', label: 'Đặt bàn', icon: <CalendarDays /> },
  { href: '/admin/settings', label: 'Cài đặt chung', icon: <Settings />, settings: true },
  { href: '/admin/tables', label: 'Sơ đồ bàn & QR', icon: <QrCode />, settings: true },
  { href: '/admin/menu', label: 'Thực đơn & Giá', icon: <UtensilsCrossed /> },
  { href: '/admin/bills', label: 'Hoá đơn', icon: <ReceiptText /> },
  { href: '/admin/debts', label: 'Công nợ', icon: <HandCoins /> },
  { href: '/admin/cashbook', label: 'Sổ thu chi', icon: <Wallet /> },
  { href: '/admin/inventory', label: 'Kho', icon: <Package /> },
  { href: '/admin/staff', label: 'Nhân viên', icon: <Users />, settings: true },
  { href: '/admin/vouchers', label: 'Ưu đãi & Vòng quay', icon: <Ticket />, settings: true },
  { href: '/admin/account', label: 'Bảo mật', icon: <ShieldCheck />, settings: true, cashier: true },
] as const satisfies ReadonlyArray<{ href: string; label: string; icon: ReactNode; settings?: boolean; cashier?: boolean }>

type ConfigTab = (typeof CONFIG_TABS)[number]
const isSettingsTab = (t: ConfigTab) => 'settings' in t && t.settings

/** Màn con mở ngay trong hộp → tab chứa nó. Mỗi màn phải có route chặn trong @modal, y như tab. */
export const CONFIG_SUBPAGES: Readonly<Record<string, ConfigTab['href']>> = {
  '/admin/settings/bill-template': '/admin/settings',
}

/**
 * Tab ứng với địa chỉ đang mở; không có = hộp thoại phải ẩn. So ĐÚNG địa chỉ, không so đầu địa chỉ: sang trang không có
 * route chặn thì Next vẫn giữ nội dung hộp cũ, để hộp hiện là che mất trang đó.
 */
export const configTabFor = (pathname: string): ConfigTab | undefined => {
  const href = Object.hasOwn(CONFIG_SUBPAGES, pathname) ? CONFIG_SUBPAGES[pathname] : pathname
  return CONFIG_TABS.find((t) => t.href === href)
}

/**
 * Tab trong nhóm ⚙ Cài đặt theo vai trò. Chủ quán thấy mọi tab; vai khác (thu ngân, quản lý) chỉ tab có cờ
 * `cashier` = "tài khoản của chính mình" (Bảo mật) → một tab nên không cần hàng tab.
 */
export function settingsTabs(role: OperatorRole) {
  return CONFIG_TABS.filter((t) => isSettingsTab(t) && (role === 'store_owner' || ('cashier' in t && t.cashier)))
}

// Độ dài lịch sử trình duyệt lúc hộp thoại MỞ — đóng là quay về đúng trang nền dù bên trong đã bấm
// lọc (Đơn hàng đổi ngày tạo thêm mục lịch sử) hay bấm sang mục khác trên thanh icon.
const BASE_KEY = 'mevo_config_modal_base'

function readBase(): number | null {
  try {
    const v = window.sessionStorage.getItem(BASE_KEY)
    return v ? Number(v) : null
  } catch {
    return null
  }
}

/** Gọi khi slot @modal rỗng (hộp thoại đã đóng bằng mọi cách, kể cả nút Back). */
export function ModalBaseReset() {
  useEffect(() => {
    try { window.sessionStorage.removeItem(BASE_KEY) } catch { /* bỏ qua */ }
  }, [])
  return null
}

export default function ConfigDialog({ storeName, role, children }: { storeName: string; role: OperatorRole; children: ReactNode }) {
  const pathname = usePathname()
  const panel = useRef<HTMLDivElement>(null)
  const closeGuardRef = useRef<CloseGuard | null>(null)
  const active = configTabFor(pathname)
  const open = active !== undefined
  const tabs = active && isSettingsTab(active) ? settingsTabs(role) : []
  // Nhóm Cài đặt có hàng tab thì tiêu đề là "Cài đặt" (tab nói đang ở mục nào); mục rail thì tiêu đề = tên mục.
  const heading = tabs.length > 1 ? { label: 'Cài đặt', icon: <Settings /> } : active

  useEffect(() => {
    if (!open) return
    try {
      // Lịch sử lúc mở = độ dài hiện tại trừ đi mục vừa được đẩy vào khi bấm link mở hộp thoại.
      if (readBase() === null) window.sessionStorage.setItem(BASE_KEY, String(window.history.length - 1))
    } catch { /* bỏ qua */ }
  }, [open])

  const closeNow = () => {
    const base = readBase()
    try { window.sessionStorage.removeItem(BASE_KEY) } catch { /* bỏ qua */ }
    const steps = base === null ? 1 : Math.max(1, window.history.length - base)
    window.history.go(-steps)
  }
  // Màn bên trong còn thay đổi chưa lưu thì để màn đó hỏi trước.
  const close = () => { if (closeGuardRef.current) closeGuardRef.current(closeNow); else closeNow() }
  // Bấm nền tối để đóng: chỉ khi nhấn VÀ thả đều trên nền — quét chọn chữ trong ô nhập lỡ thả ra ngoài không đóng.
  const backdrop = useBackdropDismiss(close)

  // Chỉ khoá cuộn trang nền + bắt Esc khi hộp thoại đang hiện (đã ẩn vì sang trang khác thì nhả ra).
  useEffect(() => {
    if (!open) return
    // defaultPrevented: một <Dialog> phía trên vừa nhận chính lần bấm Esc này (và có thể đã đóng xong trước khi tới đây).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return
      // Chưa lưu thì close() mở hộp hỏi ngay trong lần bấm này; không chặn thì trình duyệt dùng chính phím Esc đó đóng luôn hộp vừa mở.
      e.preventDefault()
      close()
    }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panel.current?.focus()
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [open])

  // Bấm sang trang KHÔNG phải cấu hình (POS, Bếp…) khi hộp thoại đang mở: slot @modal giữ nội dung cũ
  // (điều hướng mềm không khớp slot) → tự ẩn. Không dùng route bắt-mọi-đường vì nó làm /admin/<sai> hết 404.
  if (!open) return <ModalBaseReset />

  return (
    <div className="fixed inset-0 z-50 flex md:left-[76px] items-stretch justify-center bg-slate-900/60 backdrop-blur-[2px] md:items-center md:p-6" {...backdrop}>
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={heading?.label}
        className="flex h-full w-full max-w-[1280px] flex-col overflow-hidden bg-white shadow-modal outline-none md:h-[min(900px,94dvh)] md:rounded-2xl"
      >
        <header className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-4 py-3 md:px-6">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-orange-200 bg-orange-50 text-orange-600 [&>svg]:size-5" aria-hidden>{heading?.icon}</span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-bold text-slate-900">{heading?.label}</h2>
            <p className="truncate text-[13px] text-slate-500">{storeName} · thay đổi áp dụng ngay cho POS và Mini App</p>
          </div>
          <IconButton icon={<X />} label="Đóng (Esc)" onClick={close} className="shrink-0" />
        </header>
        {tabs.length > 1 && (
          <nav aria-label="Mục cài đặt" className="flex shrink-0 gap-1 overflow-x-auto border-b border-slate-200 px-2 [scrollbar-width:none] md:px-4 [&::-webkit-scrollbar]:hidden">
            {tabs.map((t) => {
              const isActive = t.href === active.href
              return (
                <Link
                  key={t.href}
                  href={t.href}
                  // Đang ở màn con của tab: tab vẫn sáng nhưng chưa phải "trang này", bấm vào là về lại tab.
                  aria-current={isActive ? (t.href === pathname ? 'page' : 'true') : undefined}
                  className={cn(
                    'inline-flex min-h-12 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-semibold whitespace-nowrap transition-colors [&>svg]:size-4',
                    isActive ? 'border-orange-600 text-orange-700' : 'border-transparent text-slate-500 hover:text-slate-900',
                  )}
                >
                  {t.icon}{t.label}
                </Link>
              )
            })}
          </nav>
        )}
        <div className="relative min-h-0 flex-1 overflow-y-auto bg-slate-50">
          <ConfigCloseGuardContext value={closeGuardRef}>{children}</ConfigCloseGuardContext>
        </div>
      </div>
    </div>
  )
}
