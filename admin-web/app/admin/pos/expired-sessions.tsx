'use client'

import { TriangleAlert } from 'lucide-react'
import type { OpenTableSession } from '@/lib/actions/table-session'
import { formatVND } from '@/lib/utils'

/**
 * Phiên đã tự hết hạn nhưng CÒN tiền chưa thu. Bàn đã trống nên không có ô bàn / thanh Timeline nào
 * dẫn tới bill, mà POS là nơi DUY NHẤT thu tiền (quyết định 2026-11-11) — phải có lối vào ở đây.
 */
export function expiredUnpaidSessions(sessions: OpenTableSession[]): OpenTableSession[] {
  return sessions
    .filter((s) => s.status !== 'open' && s.needs_review && s.unpaid_total > 0)
    .sort((a, b) => a.opened_at.localeCompare(b.opened_at))
}

// Trình duyệt ghi "31-12", quán quen đọc "31/12".
const vnDate = (iso: string) => new Date(iso).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit' }).replace('-', '/')
const vnTime = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })

/** Nhóm theo ngày mở bàn (giờ VN), ngày mới nhất trước; trong ngày thì bàn mở trước đứng trước. */
export function expiredByDay(sessions: OpenTableSession[]): { day: string; rows: OpenTableSession[] }[] {
  const days = new Map<string, OpenTableSession[]>()
  for (const s of expiredUnpaidSessions(sessions)) {
    const day = vnDate(s.opened_at)
    days.set(day, [...(days.get(day) ?? []), s])
  }
  return [...days].map(([day, rows]) => ({ day, rows })).reverse()
}

/**
 * Một dòng ở đầu cột Việc cần xử lý: số bàn + tổng tiền. Bấm mới xổ danh sách, dài thì cuộn trong khung riêng để
 * không đẩy việc đang chờ xuống dưới khi quán đông.
 */
export function ExpiredSessions({
  sessions,
  selectedSessionId,
  open,
  onToggle,
  onOpen,
}: {
  sessions: OpenTableSession[]
  selectedSessionId: string | null
  open: boolean
  onToggle: () => void
  onOpen: (sessionId: string) => void
}) {
  const summary = expiredDebtSummary(sessions)
  if (!summary) return null
  return (
    <section aria-label="Bàn hết hạn còn tiền chưa thu" className="shrink-0 border-b border-border bg-surface">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex min-h-11 w-full cursor-pointer items-center gap-2 px-4 text-left text-sm font-semibold text-critical tabular hover:bg-item-hover"
      >
        <TriangleAlert className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">{`${summary.count} bàn chưa thu · ${formatVND(summary.total)}`}</span>
        <span className="shrink-0 text-[13px] font-medium text-muted">{open ? 'Thu gọn' : 'Xem'}</span>
      </button>
      {open && (
        <div className="max-h-[272px] overflow-y-auto overscroll-contain border-t border-border">
          {expiredByDay(sessions).map((g) => (
            <div key={g.day}>
              <h3 className="bg-background px-4 pt-2 pb-1 text-[13px] font-semibold text-muted">{`${g.day} · ${g.rows.length} bàn`}</h3>
              <ul>
                {g.rows.map((s) => (
                  <li key={s.session_id} className="border-t border-border">
                    <button
                      type="button"
                      onClick={() => onOpen(s.session_id)}
                      aria-pressed={s.session_id === selectedSessionId}
                      className="flex min-h-11 w-full cursor-pointer items-center gap-3 px-4 text-left text-sm hover:bg-item-hover aria-pressed:bg-critical-bg"
                    >
                      <span className="max-w-[45%] min-w-14 truncate font-semibold text-foreground">{s.table_number}</span>
                      <span className="min-w-0 flex-1 text-[13px] text-muted tabular">{`mở ${vnTime(s.opened_at)}`}</span>
                      <span className="shrink-0 font-semibold text-foreground tabular">{formatVND(s.unpaid_total)}</span>
                      <span className="shrink-0 font-semibold text-primary">Thu</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

/** Số bàn + tổng tiền chưa thu của phiên hết hạn — cùng bộ chọn expiredUnpaidSessions. null = không có. */
export function expiredDebtSummary(sessions: OpenTableSession[]): { count: number; total: number } | null {
  const rows = expiredUnpaidSessions(sessions)
  if (rows.length === 0) return null
  return { count: rows.length, total: rows.reduce((n, s) => n + s.unpaid_total, 0) }
}
