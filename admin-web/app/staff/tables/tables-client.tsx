'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CircleCheckBig, Ellipsis, HandPlatter, LoaderCircle, Pencil, Plus, Trash2, X } from 'lucide-react'
import SessionInfoForm from '@/components/session-info-form'
import VoidRequestForm from './void-request-form'
import { Badge, StatusDot } from '@/components/ui/badge'
import { Button, IconButton } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Banner, EmptyState } from '@/components/ui/feedback'
import { TABLE_STATE } from '@/components/ui/status'
import { tableVisualState } from '@/lib/table-status'
import { cn } from '@/lib/utils'
import { watchOpenSessions } from '@/lib/open-sessions-watch'
import { createClient } from '@/lib/supabase/client'
import {
  addTableToSession,
  closeTableSession,
  type OpenTableSession,
  type SessionOrderItem,
  type SessionOrderRow,
  type SessionTable,
} from '@/lib/actions/table-session'
import { assignTrayColors } from '@/lib/tray-colors'
import { billTotals } from '@/lib/bill-discount'
import { sessionTimeoutMessage } from '@/lib/session-timeout'
import { areaColorClasses } from '@/lib/area-colors'
import { groupTablesByArea, type StaffArea } from '@/lib/staff-area-groups'
import { staffOrderStatusLabel } from '@/lib/staff-order-display'
import { guestLabel, sessionGuest } from '@/lib/session-guest'
import { sessionNote } from '@/lib/session-info'
import { canRequestVoid, cutQuantity, pendingVoid } from '@/lib/void-request'
import { canServe, servedProgress } from '@/lib/item-served'
import { carerLabel, isMyTable, otherCarers, rankTables } from '@/lib/my-tables'
import { setItemServed } from '@/lib/actions/void-requests'

const dong = (n: number) => n.toLocaleString('vi-VN') + 'đ'

// Chốt giờ Việt Nam: trang này vẽ trước ở máy chủ chạy giờ UTC, để trống thì React báo lỗi #418 khi tải trang.
const gio = (iso: string) =>
  new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })

// Hai dòng cùng món khác topping phải phân biệt được, không thì xin huỷ nhầm dòng (khác cả giá).
const toppingText = (item: SessionOrderItem) =>
  item.toppings?.length ? '+ ' + item.toppings.map((t) => t.name).join(', ') : ''

const itemLabel = (item: SessionOrderItem) => [item.name, toppingText(item)].filter(Boolean).join(' ')

export const voidSheetTitle = (item: SessionOrderItem, tableNumber: string) =>
  `Xin huỷ: ${itemLabel(item)} ×${item.quantity} · ${tableNumber}`

const STATUS_LABEL: Record<string, string> = {
  pending: 'Chờ xử lý',
  confirmed: 'Đã nhận',
  cooking: 'Đang làm',
  ready: 'Xong',
  paid: 'Hoàn tất',
}

// Màn này KHÔNG thu tiền: bàn trả sau chỉ thu ở POS → Thanh toán (nơi duy nhất có giảm giá, ghi nợ,
// kết hợp tiền mặt + chuyển khoản). Ở đây chỉ xem bill, xác nhận món đã ra, xin huỷ món, thêm bàn trống vào bàn đang có khách và bỏ
// bàn (vai POS). Ghép mâm / nhập mâm / chuyển quyền gọi món là việc của POS (quyết định 2026-11-12, mig 133 chặn cả server).
type Sheet =
  | { kind: 'none' }
  | { kind: 'more'; session: OpenTableSession }
  | { kind: 'reset'; session: OpenTableSession }
  | { kind: 'addTable'; session: OpenTableSession }
  | { kind: 'info'; session: OpenTableSession }
  | { kind: 'void'; session: OpenTableSession; order: SessionOrderRow; item: SessionOrderItem }

export default function TablesClient({
  storeId,
  paymentTiming,
  allTables,
  initialSessions,
  initialError,
  myName,
  canReset,
  areas,
}: {
  storeId: string
  paymentTiming: 'prepay' | 'postpay'
  allTables: Array<SessionTable & { area_id: string | null }>
  initialSessions: OpenTableSession[]
  initialError: string | null
  /** Tên người đang xem, để không ghi chính họ là người khác đang phụ trách. */
  myName?: string | null
  /** Chủ quán / quản lý / thu ngân: được "Bỏ bàn" (đóng phiên không thu tiền). Nhân viên phục vụ thì không. */
  canReset: boolean
  areas: StaffArea[]
}) {
  const [sessions, setSessions] = useState(initialSessions)
  const [error, setError] = useState(initialError)
  const [busy, setBusy] = useState(false)
  // Lỗi hiện NGAY trong sheet đang mở (bỏ bàn) — Banner đầu trang bị sheet che mất.
  const [sheetError, setSheetError] = useState<string | null>(null)
  const [sheet, setSheet] = useState<Sheet>({ kind: 'none' })
  const [connected, setConnected] = useState(false)
  // Form trong ngăn kéo đang gửi (tên khách / ghi chú, xin huỷ món): không cho đóng (X, Esc, bấm nền).
  const [formSaving, setFormSaving] = useState(false)

  // KHÔNG cộng dồn tại chỗ: tổng tiền phải do server tính — nhiều nguồn cùng đổi một phiên (khách gọi thêm, bếp đổi
  // trạng thái, nhân viên khác sửa bill), cộng tay ở client là mời hai số lệch nhau. Bill nào đổi thì đọc lại bill đó.
  const watch = useRef<ReturnType<typeof watchOpenSessions> | null>(null)
  // router.refresh() đưa mảng mới xuống: chỉ dùng bản lúc vào trang, không dựng lại bộ nghe.
  const [firstSessions] = useState(initialSessions)
  /** Xong khi danh sách trên màn đã mới hơn lúc gọi. */
  const reload = useCallback(async () => { await watch.current?.refresh() }, [])
  // Xếp hạng thẻ lúc mở màn và lúc mở lại máy; giữa chừng giữ nguyên để thẻ không nhảy dưới ngón tay.
  const [ranks, setRanks] = useState(() => rankTables(initialSessions, myName))
  useEffect(() => {
    let latest = firstSessions
    let first = true
    const watcher = watch.current = watchOpenSessions({
      client: createClient(), storeId, initial: firstSessions, onError: setError, onConnected: setConnected,
      onSessions: (next) => {
        // Lượt đọc đầu là bản mới nhất (trang có thể lấy từ bộ nhớ đệm): xếp lại từ đầu.
        const fresh = first
        first = false
        latest = next
        setSessions(next)
        setRanks((prev) => rankTables(next, myName, fresh ? undefined : prev))
      },
    })
    const onVisible = () => { if (document.visibilityState === 'visible') setRanks(rankTables(latest, myName)) }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
    return () => {
      watcher.dispose()
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
    }
  }, [storeId, firstSessions, myName])

  // Bàn trống = bàn không nằm trong phiên nào đang mở.
  const freeTables = useMemo(() => {
    const busyIds = new Set<string>()
    for (const s of sessions) {
      if (s.status !== 'open') continue
      for (const t of s.tables) busyIds.add(t.id)
    }
    return allTables.filter((t) => !busyIds.has(t.id))
  }, [sessions, allTables])
  const freeByArea = useMemo(() => groupTablesByArea(freeTables, areas), [freeTables, areas])

  // Cùng hàm với màn Chọn bàn (/staff/order) → một mâm chỉ có đúng một màu trên cả hai màn.
  const trayColors = useMemo(() => assignTrayColors(sessions), [sessions])

  const liveSessions = sessions.filter((s) => !s.needs_review)
    .sort((a, b) => (ranks.get(a.session_id) ?? 3) - (ranks.get(b.session_id) ?? 3))
  const everyone = new Set(sessions.flatMap((s) => otherCarers(s, myName)))
  if (myName) everyone.add(myName)
  const reviewSessions = sessions.filter((s) => s.needs_review)

  const finish = async (msg?: string) => {
    setBusy(false)
    setSheetError(null)
    setSheet({ kind: 'none' })
    if (msg) setError(msg)
    await reload()
  }

  // Bỏ bàn: đóng phiên không thu tiền. Server action ném (mất mạng) thì báo trong sheet, không kẹt busy.
  const doReset = async (session: OpenTableSession) => {
    if (!canReset) return
    setBusy(true)
    setSheetError(null)
    try {
      const res = await closeTableSession(session.session_id, 'staff_reset')
      if (!res.ok) {
        setSheetError(res.error)
        return
      }
      await finish(
        res.ordersLeftInKitchen > 0
          ? `Đã bỏ bàn. Còn ${res.ordersLeftInKitchen} món đã vào bếp — vẫn nằm ở màn bếp, xử lý tay.`
          : undefined,
      )
    } catch {
      setSheetError('Lỗi kết nối. Tải lại trang để xem bàn đã được bỏ chưa rồi thử lại.')
    } finally {
      setBusy(false)
    }
  }

  // Khoá theo TỪNG món: bấm xong món này bấm ngay món khác được, không phải chờ mạng.
  const [servingIds, setServingIds] = useState<ReadonlySet<string>>(new Set())
  const toggleServed = async (item: SessionOrderItem) => {
    if (servingIds.has(item.id)) return
    setServingIds((prev) => new Set(prev).add(item.id))
    setError(null)
    try {
      const res = await setItemServed(item.id, !item.served_at)
      if (res.ok) await reload()
      else setError(res.error)
    } catch {
      setError('Lỗi kết nối, chưa chắc đã lưu. Xem lại món rồi bấm lại.')
    } finally {
      setServingIds((prev) => { const next = new Set(prev); next.delete(item.id); return next })
    }
  }

  const doSimple = async (fn: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true)
    const res = await fn()
    if (!res.ok) {
      setBusy(false)
      setError(res.error ?? 'Lỗi')
      return
    }
    await finish()
  }

  const dongSheet = () => { if (!busy && !formSaving) { setSheetError(null); setSheet({ kind: 'none' }) } }
  const openSheet = (next: Sheet) => { setSheetError(null); setSheet(next) }

  const sheetTitle =
    sheet.kind === 'more'
      ? sheet.session.table_number
      : sheet.kind === 'reset'
        ? `Bỏ ${sheet.session.table_number} mà KHÔNG thu tiền?`
        : sheet.kind === 'addTable'
          ? `Thêm bàn vào ${sheet.session.table_number}`
          : sheet.kind === 'info'
            ? `Tên khách và ghi chú · ${sheet.session.table_number}`
            : sheet.kind === 'void'
              ? voidSheetTitle(sheet.item, sheet.session.table_number)
              : ''

  const renderSession = (s: OpenTableSession) => {
        const tray = trayColors.get(s.session_id)
        const state = TABLE_STATE[tableVisualState(s)]
        const guest = sessionGuest(s)
        const note = sessionNote(s)
        const progress = servedProgress(s)
        return (
        <li
          key={s.session_id}
          id={`session-${s.session_id}`}
          className={cn(
            'rounded-xl border bg-surface p-3',
            s.needs_review ? 'border-critical-border' : 'border-border',
            tray?.color.bar,
          )}
        >
          {s.needs_review && (
            <Banner tone="error" title={`${sessionTimeoutMessage(s.idle_timeout_minutes)} nên bàn được mở khoá`} className="mb-3 p-3">
              Vẫn còn <b className="font-semibold tabular">{dong(s.unpaid_total)} chưa thu</b>.
            </Banner>
          )}

          <div className="mb-2 flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold text-foreground">
                {s.table_number}
                <Badge tone={isMyTable(s) ? 'info' : otherCarers(s, myName).length > 0 ? 'neutral' : 'warning'}>
                  {carerLabel(s, myName, everyone)}
                </Badge>
                {tray && <span className={`text-[13px] font-medium ${tray.color.label}`}>Mâm {tray.index}</span>}
                {s.is_open_ordering && s.tables.length > 1 && (
                  <span className="text-[13px] font-normal text-muted">· mâm {s.tables.length} bàn</span>
                )}
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-[13px] text-muted">
                <StatusDot tone={state.tone} />
                {state.label} · mở lúc {gio(s.opened_at)} · {s.order_count} đơn
                {s.opened_by === 'staff' && ' · nhân viên mở'}
              </p>
              {guest && <p className="mt-1 text-[13px] font-medium break-words text-foreground">{guestLabel(guest)}</p>}
              {note && <p className="mt-0.5 text-[13px] break-words whitespace-pre-line text-muted">{note}</p>}
            </div>
            <span className="shrink-0 font-semibold text-foreground tabular">{dong(billTotals([s]).payable)}</span>
          </div>

          {s.orders.length > 0 && (
            <OrderList
              session={s}
              disabled={busy}
              servingIds={servingIds}
              onToggleServed={(item) => void toggleServed(item)}
              onRequestVoid={(order, item) => openSheet({ kind: 'void', session: s, order, item })}
            />
          )}

          <div className="flex items-center gap-2">
            <p className={cn('min-w-0 flex-1 text-[13px] tabular', progress.served === progress.total ? 'font-medium text-success' : 'text-muted')}>
              {!s.needs_review && progress.total > 0 && `Đã ra ${progress.served}/${progress.total} món`}
            </p>
            <IconButton icon={<Ellipsis />} label="Thao tác khác" onClick={() => openSheet({ kind: 'more', session: s })} disabled={busy} className="border border-border-strong bg-surface" />
          </div>
        </li>
        )
  }

  return (
    <div className="relative mx-auto flex h-full max-w-md flex-col bg-background">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-surface px-4 py-2.5">
        <span className="inline-flex items-center gap-1.5 text-[13px] text-muted" role="status">
          <StatusDot tone={connected ? 'success' : 'neutral'} />
          {connected ? 'Đang cập nhật trực tiếp' : 'Mất kết nối — đang thử lại...'}
        </span>
      </div>

      {error && (
        <div className="px-4 pt-3">
          <Banner tone="warning" title={error} onClose={() => setError(null)} />
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto pb-6">
        <div className="px-4 py-3">
        {sessions.length === 0 ? (
          <div className="py-8">
            <EmptyState className="py-0">Chưa có bàn nào đang mở.</EmptyState>
            {paymentTiming === 'prepay' && (
              <p className="mt-2 text-center text-[13px] text-muted">
                Quán đang chạy <b className="font-semibold">trả trước</b> — phiên bàn chỉ dùng ở chế độ trả sau.
              </p>
            )}
          </div>
        ) : (
          <>
          {liveSessions.length > 0 && <ul className="space-y-3">{liveSessions.map(renderSession)}</ul>}
          {/* Phiên tự đóng sau thời gian không hoạt động mà còn tiền chưa thu: vẫn phải hiện (không nuốt
              tiền), nhưng gom xuống cuối, gập lại — không chen lên trên các bàn đang có khách thật. */}
          {reviewSessions.length > 0 && (
            <details className="mt-4 rounded-xl border border-critical-border bg-surface p-3">
              <summary className="cursor-pointer text-sm font-semibold text-error-text">
                Phiên hết hạn chưa thu ({reviewSessions.length}) · <span className="tabular">{dong(reviewSessions.reduce((n, s) => n + s.unpaid_total, 0))}</span>
              </summary>
              <p className="mt-1 text-[13px] text-muted">{canReset ? 'Thu nốt tiền ở POS (Thanh toán) hoặc bỏ bàn để dọn khỏi danh sách.' : 'Báo thu ngân / chủ quán xử lý trên máy POS.'}</p>
              <ul className="mt-3 space-y-3">{reviewSessions.map(renderSession)}</ul>
            </details>
          )}
          </>
        )}
        </div>
      </div>

      {sheet.kind !== 'none' && (
        <Dialog
          open
          placement="side"
          title={sheetTitle}
          onClose={dongSheet}
          dismissible={!busy && !formSaving}
          className="md:inset-x-0 md:top-auto md:bottom-0 md:mx-auto md:h-auto md:max-h-[85dvh] md:w-full md:max-w-md md:rounded-none md:rounded-t-2xl"
        >
            {sheet.kind === 'more' && (
              <MoreActions session={sheet.session} canReset={canReset} busy={busy} canAddTable={freeTables.length > 0} onOpen={openSheet} />
            )}

            {sheet.kind === 'info' && (
              <SessionInfoForm
                key={sheet.session.session_id}
                session={sheet.session}
                onSaved={() => void finish().catch((e) => console.warn(e))}
                onCancel={dongSheet}
                onSavingChange={setFormSaving}
              />
            )}

            {sheet.kind === 'void' && (
              <VoidRequestForm
                key={sheet.item.id}
                item={sheet.item}
                // Máy khác đã xin món này trước thì server vẫn trả ok: tải lại để thẻ hiện đúng số đang xin.
                onSaved={() => void finish().catch((e) => console.warn(e))}
                onSavingChange={setFormSaving}
              />
            )}

            {canReset && sheet.kind === 'reset' && (
              <>
                {sheetError && <Banner tone="error" title={sheetError} className="mb-3" />}
                <p className="text-sm text-muted">
                  <span className="font-semibold text-foreground tabular">{dong(sheet.session.total)}</span> sẽ không được ghi nhận. Món chưa nấu bị huỷ; món đã
                  vào bếp giữ nguyên và vẫn phải xử lý tay.
                </p>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <Button size="touch" onClick={() => openSheet({ kind: 'more', session: sheet.session })}>Quay lại</Button>
                  <Button variant="danger" size="touch" onClick={() => void doReset(sheet.session)} disabled={busy}>Bỏ bàn</Button>
                </div>
              </>
            )}

            {sheet.kind === 'addTable' && (
              <>
                <AreaTableGroups groups={freeByArea} render={(t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        void doSimple(() => addTableToSession(sheet.session.session_id, t.id))
                      }
                      disabled={busy}
                      className="min-h-12 cursor-pointer rounded-lg border border-border-strong text-sm font-medium text-foreground active:bg-item-hover disabled:opacity-50"
                    >
                      {t.table_number}
                    </button>
                )} />
                {freeTables.length === 0 && <EmptyState>Không còn bàn trống nào.</EmptyState>}
              </>
            )}
        </Dialog>
      )}
    </div>
  )
}

/** Các lượt gọi trong thẻ bàn, mỗi món một dòng. Nhân viên chỉ XIN huỷ được — bỏ món là việc của POS. */
function OrderList({ session, disabled, servingIds, onToggleServed, onRequestVoid }: {
  session: OpenTableSession
  disabled: boolean
  /** Món đang gửi xác nhận. */
  servingIds: ReadonlySet<string>
  onToggleServed: (item: SessionOrderItem) => void
  onRequestVoid: (order: SessionOrderRow, item: SessionOrderItem) => void
}) {
  return (
    <ul className="mb-3 space-y-2 border-t border-border pt-2">
      {session.orders.map((o) => (
        <li key={o.id} className="text-[13px]">
          <p className="text-muted tabular">
            {gio(o.created_at)} · {staffOrderStatusLabel(o.status, o.order_source, STATUS_LABEL)}
            {o.payment_received_at && ' ✓'}
          </p>
          {o.items.length === 0 ? (
            <p className="text-foreground/80">Không có món</p>
          ) : (
            <ul>
              {o.items.map((it) => {
                const pending = pendingVoid(it)
                const cancelled = it.void_type === 'cancelled'
                const gift = !cancelled && (it.void_type === 'gift' || it.is_gift)
                const cut = it.void_type ? 0 : cutQuantity(it)
                const rejected = !it.void_type && it.void_request?.status === 'rejected'
                // Phiên hết hạn (needs_review): thu ngân xử lý, không xin huỷ ở đây.
                const canAsk = !session.needs_review && canRequestVoid(o, it)
                const canMark = !session.needs_review && canServe(o, it)
                const serving = servingIds.has(it.id)
                return (
                  <li key={it.id} className="flex min-h-11 items-center justify-between gap-2 py-0.5">
                    <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      <p className={cancelled ? 'text-muted line-through' : 'text-foreground/80'}>{it.name} ×{it.quantity}</p>
                      {toppingText(it) && <p className="text-[12px] text-muted">{toppingText(it)}</p>}
                      {cut > 0 && <p className="text-muted tabular">Đã huỷ ×{cut}</p>}
                      {canMark && it.served_at && (
                        <p className="text-success tabular">Đã ra {[gio(it.served_at), it.served_by_name].filter(Boolean).join(' · ')}</p>
                      )}
                      {rejected && <p className="text-error-text">Không được duyệt</p>}
                    </div>
                    {cancelled && <span className="shrink-0 text-muted">Đã huỷ</span>}
                    {gift && <span className="shrink-0 text-muted">Tặng</span>}
                    {!it.void_type && pending && <span className="shrink-0 font-medium text-foreground tabular">Đang xin huỷ ×{pending.quantity}</span>}
                    {canMark && (
                      <IconButton
                        size="touch"
                        icon={serving ? <LoaderCircle className="animate-spin motion-reduce:animate-none" /> : it.served_at ? <CircleCheckBig /> : <HandPlatter />}
                        label={it.served_at ? `Đã ra ${itemLabel(it)}, bấm để bỏ xác nhận` : `Xác nhận đã ra ${itemLabel(it)}`}
                        aria-pressed={Boolean(it.served_at)}
                        aria-busy={serving || undefined}
                        disabled={disabled || serving}
                        onClick={() => onToggleServed(it)}
                        className={cn('border', it.served_at ? 'border-transparent bg-success-bg text-success' : 'border-border-strong bg-surface text-foreground')}
                      />
                    )}
                    {/* Món đã ra không còn nút xin huỷ: chừa chỗ trống để nút đã ra không trượt sang, bấm đúp khỏi trúng nhầm. */}
                    {canMark && it.served_at && !it.void_type && !pending && <span aria-hidden className="size-12 shrink-0" />}
                    {canAsk && (
                      <IconButton
                        size="touch"
                        icon={<X />}
                        label={`${rejected ? 'Xin lại' : 'Xin'} huỷ ${itemLabel(it)}`}
                        disabled={disabled}
                        onClick={() => onRequestVoid(o, it)}
                        className="border border-border-strong bg-surface text-danger"
                      />
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </li>
      ))}
    </ul>
  )
}

/** Nội dung ngăn "Thao tác khác" của một bàn. */
export function MoreActions({ session, canReset, busy, canAddTable, onOpen }: {
  session: OpenTableSession
  canReset: boolean
  busy: boolean
  canAddTable: boolean
  onOpen: (next: Sheet) => void
}) {
  return (
    <div className="space-y-2">
      {/* Mọi vai đều sửa được; phiên đã đóng thì server từ chối nên không hiện. */}
      {session.status === 'open' && (
        <ActionRow
          icon={<Pencil />}
          title="Tên khách và ghi chú"
          onClick={() => onOpen({ kind: 'info', session })}
          disabled={busy}
        />
      )}
      <ActionRow
        icon={<Plus />}
        title="Thêm bàn vào mâm"
        description="Khách đang ngồi có thêm bạn tới, kê thêm bàn trống cạnh nhau. Thêm xong cả nhóm gọi vào một bill."
        onClick={() => onOpen({ kind: 'addTable', session })}
        disabled={busy || !canAddTable}
      />
      {canReset && (
        <ActionRow
          danger
          icon={<Trash2 />}
          title="Bỏ bàn (không thu tiền)"
          description="Dùng cho đơn ma. Huỷ món chưa nấu, giữ nguyên món đã vào bếp."
          onClick={() => onOpen({ kind: 'reset', session })}
          disabled={busy}
        />
      )}
    </div>
  )
}

/** Lưới bàn chia theo khu (tiêu đề + chấm màu khu). Quán chưa chia khu → một lưới không tiêu đề. */
function AreaTableGroups<T extends { id: string; area_id: string | null }>({ groups, render, className }: {
  groups: { area: StaffArea | null; tables: T[] }[]
  render: (t: T) => React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('space-y-3', className)}>
      {groups.map((g) => {
        const c = g.area ? areaColorClasses(g.area.color) : null
        const title = g.area ? g.area.name : groups.length > 1 ? 'Chưa phân khu' : null
        return (
          <section key={g.area?.id ?? 'loose'} aria-label={title ?? 'Bàn trống'}>
            {title && (
              <p className={cn('mb-1.5 flex items-center gap-2 text-[13px] font-semibold', c ? c.text : 'text-muted')}>
                {c && <span className={cn('size-2.5 rounded-full', c.dot)} aria-hidden />}
                {title}
              </p>
            )}
            <div className="grid grid-cols-3 gap-2">{g.tables.map(render)}</div>
          </section>
        )
      })}
    </div>
  )
}

function ActionRow({ icon, title, description, onClick, disabled, danger = false }: {
  icon: React.ReactNode
  title: string
  description?: string
  onClick: () => void
  disabled?: boolean
  danger?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex w-full cursor-pointer items-start gap-3 rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        danger ? 'border-transparent bg-danger-bg active:bg-danger-bg-hover' : 'border-border-strong active:bg-item-hover',
      )}
    >
      <span className={cn('mt-0.5 inline-flex shrink-0 [&>svg]:size-5', danger ? 'text-danger' : 'text-muted')} aria-hidden>{icon}</span>
      <span className="min-w-0">
        <span className={cn('block text-sm font-medium', danger ? 'text-danger' : 'text-foreground')}>{title}</span>
        {description && <span className={cn('mt-0.5 block text-[13px]', danger ? 'text-danger/80' : 'text-muted')}>{description}</span>}
      </span>
    </button>
  )
}
