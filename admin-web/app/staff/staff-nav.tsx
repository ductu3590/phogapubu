'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { CalendarClock, ClipboardList, LayoutGrid, ReceiptText } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useStaffPreorders } from './preorders-provider'

const tabs = [
  { href: '/staff/order', label: 'Đặt món', icon: ReceiptText },
  { href: '/staff/orders', label: 'Đang xử lý', icon: ClipboardList },
  { href: '/staff/preorders', label: 'Đặt trước', icon: CalendarClock },
  { href: '/staff/tables', label: 'Bàn', icon: LayoutGrid },
]

export default function StaffNav() {
  const path = usePathname()
  const { enabled, rows } = useStaffPreorders()
  const count = rows?.length ?? 0
  return (
    <nav aria-label="Khu nhân viên" className="flex shrink-0 border-b border-border bg-surface">
      {tabs.filter((t) => enabled || t.href !== '/staff/preorders').map((t) => {
        const active =
          t.href === '/staff/order'
            ? path === t.href || path === '/staff'
            : path === t.href || path.startsWith(t.href + '/')
        const Icon = t.icon
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'relative flex min-h-[54px] min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[13px] leading-none font-medium whitespace-nowrap transition-colors',
              'after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full',
              active ? 'text-primary after:bg-primary' : 'text-foreground/70 active:bg-item-hover',
            )}
          >
            <Icon className="size-[18px]" aria-hidden />
            {t.href === '/staff/preorders' && count > 0 ? `${t.label} ${count}` : t.label}
          </Link>
        )
      })}
    </nav>
  )
}
