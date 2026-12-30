'use client'

import { ArrowLeft, ChevronRight } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import ConfirmDialog from '@/app/admin/pos/confirm-dialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { parseSettingsSection, type SettingsSectionId } from './settings-sections'
import { UnsavedContext } from './unsaved'
import { useLeaveGuard } from './use-leave-guard'

export type SettingsSection = { id: SettingsSectionId; label: string; summary: string; content: ReactNode; wide?: boolean }

/**
 * Cài đặt chung: danh mục bên trái, mỗi lần chỉ hiện một mục bên phải. Màn hẹp: danh mục trước, bấm vào mục mới thấy
 * nội dung, có nút quay lại. Mọi mục LUÔN được dựng sẵn và chỉ ẩn đi, nên đang sửa dở mà sang mục khác không mất chữ.
 */
export default function SettingsLayout({ sections }: { sections: SettingsSection[] }) {
  // Mở thẳng một mục bằng ?muc=. Đọc ở trình duyệt chứ không nhận từ máy chủ: Next có thể bày lại bản /admin/settings đã
  // lưu sẵn (không kèm ?muc=) khi bấm từ màn Mẫu hoá đơn về.
  const muc = parseSettingsSection(useSearchParams().get('muc'))
  // null = chưa chọn: màn rộng hiện mục đầu, màn hẹp hiện danh mục.
  const [chosen, setChosen] = useState(muc)
  const [prevMuc, setPrevMuc] = useState(muc)
  if (muc !== prevMuc) {
    setPrevMuc(muc)
    if (muc) setChosen(muc)
  }
  const shown = chosen ?? sections[0].id
  const [unsaved, setUnsaved] = useState<ReadonlySet<string>>(new Set())
  const report = useCallback((key: string, dirty: boolean) => setUnsaved((cu) => {
    const moi = new Set(cu)
    if (dirty) moi.add(key)
    else moi.delete(key)
    return moi
  }), [])
  const chuaLuu = (id: SettingsSectionId) => [...unsaved].some((k) => k.startsWith(`${id}|`))
  const guard = useLeaveGuard(unsaved.size > 0)

  const body = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const nav = useRef<HTMLElement>(null)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    body.current?.scrollTo(0, 0)
    // Màn hẹp: nút vừa bấm biến mất cùng danh mục → đưa con trỏ tới chỗ vừa hiện ra.
    if (chosen === null) nav.current?.querySelector<HTMLElement>('[aria-current]')?.focus()
    else if (nav.current?.offsetParent === null) title.current?.focus()
  }, [chosen])

  return (
    <div className="flex min-h-0 flex-1 bg-background">
      <nav ref={nav} aria-label="Các mục Cài đặt chung" className={cn('w-full shrink-0 overflow-y-auto bg-surface p-2 md:block md:w-64 md:border-r md:border-border lg:w-72', chosen !== null && 'hidden')}>
        <ul className="max-md:divide-y max-md:divide-border">
          {sections.map((s) => {
            const active = s.id === shown
            const dot = chuaLuu(s.id)
            return (
              <li key={s.id}>
                <button
                  type="button"
                  aria-current={active ? 'true' : undefined}
                  onClick={() => setChosen(s.id)}
                  className={cn('flex min-h-14 w-full cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-left transition-colors hover:bg-background', active && 'md:bg-orange-50 md:hover:bg-orange-50')}
                >
                  <span className="min-w-0 flex-1">
                    <span className={cn('block text-sm font-semibold text-foreground', active && 'md:text-orange-700')}>{s.label}</span>
                    <span className="block truncate text-[13px] text-muted">{s.summary}</span>
                  </span>
                  {dot && <span className="size-2.5 shrink-0 rounded-full bg-orange-600"><span className="sr-only">Chưa lưu</span></span>}
                  <ChevronRight className="size-4 shrink-0 text-muted md:hidden" aria-hidden />
                </button>
              </li>
            )
          })}
        </ul>
      </nav>

      <div ref={body} className={cn('min-w-0 flex-1 overflow-y-auto p-4 md:block md:p-6', chosen === null && 'hidden')}>
        <Button className="mb-3 md:hidden" icon={<ArrowLeft />} onClick={() => setChosen(null)}>Các mục cài đặt</Button>
        {sections.map((s) => (
          <section key={s.id} aria-label={s.label} hidden={s.id !== shown} className={cn('@container', !s.wide && 'max-w-3xl')}>
            <h2 ref={s.id === shown ? title : undefined} tabIndex={-1} className="mb-4 text-lg font-bold text-foreground outline-none">{s.label}</h2>
            <Muc id={s.id} report={report}>{s.content}</Muc>
          </section>
        ))}
      </div>

      <ConfirmDialog
        open={guard.asking}
        busy={false}
        tone="danger"
        title="Thoát khi chưa lưu?"
        description={`Thay đổi ở mục ${sections.filter((s) => chuaLuu(s.id)).map((s) => s.label).join(', ')} sẽ mất.`}
        confirmLabel="Thoát, không lưu"
        onCancel={guard.stay}
        onConfirm={guard.leave}
      />
    </div>
  )
}

function Muc({ id, report, children }: { id: SettingsSectionId; report: (key: string, dirty: boolean) => void; children: ReactNode }) {
  const cuaMuc = useCallback((key: string, dirty: boolean) => report(`${id}|${key}`, dirty), [id, report])
  return <UnsavedContext value={cuaMuc}>{children}</UnsavedContext>
}
