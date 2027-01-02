'use client'

// Màn POS thu ngân (/admin/pos) — bố cục theo bản Stitch P01–P05 (spec 2026-10-03-pos-stitch-layout-design).
// Thay hẳn /admin/cashier cũ (đã xoá 2026-10-03 sau POS-1..4 PASS; URL cũ chuyển hướng về đây).
// Logic dữ liệu / thao tác giữ nguyên của POS cũ: cùng server action, cùng watcher realtime, cùng chuông.

import { printDocument } from '@/lib/print/print-document'
import { confirmAndPrint, decideAndPrint, paidBillFailure, printAddedItems, printPaidBill, printQuantityCut, printVoidSlip, quantitySlipFailure, reprintRequest, voidSlipFailure } from './print-actions'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeftRight, Bell, BellRing, CalendarClock, CalendarDays, CalendarPlus, Check, Layers, ListTodo, ReceiptText, TriangleAlert, UserPlus, UserRound, Volume2, X, Zap } from 'lucide-react'
import { TableStateLegend } from '@/components/ui/badge'
import { Button, IconButton } from '@/components/ui/button'
import { Banner, Skeleton, SkeletonList } from '@/components/ui/feedback'
import { useToast } from '@/components/ui/toast'
import type { StatusTone } from '@/components/ui/status'
import { createClient } from '@/lib/supabase/client'
import {
  addTableToSession,
  closeTableSession,
  collectTableBill,
  createTraySession,
  mergeSessionIntoTray,
  moveSessionTable,
  moveSessionToTable,
  releaseTableSessionHost,
  setSessionDiscount,
  setSessionsDiscount,
  type OpenTableSession,
} from '@/lib/actions/table-session'
import type { BillDiscount } from '@/lib/bill-discount'
import type { BankAccountFields } from '@/lib/vietqr'
import { runCollect } from '@/lib/collect-outcome'
import {
  addManualItems,
  confirmOrder,
  rejectOrder,
  restoreOrderItem,
  setOrderItemQuantity,
  walkInOrder,
  type OrderRejectReason,
  type PosManualItem,
  voidOrderItem,
} from '@/lib/actions/pos-order'
import { decideItemVoid } from '@/lib/actions/void-requests'
import { playBell, ringBellOnce, stopBell, unlockBell } from '@/lib/bell'
import BellVolumeControl from '@/components/bell-volume-control'
import { PosLockButton } from '@/components/pos-lock'
import type { FloorSnapshot } from '@/lib/area-layout'
import { assignTrayColors, type TrayAssignment } from '@/lib/tray-colors'
import { moveTargets as buildMoveTargets } from '@/lib/table-move'
import { LOST_TARGET, actionBlocked, pickTable, reservationCanMove, tableActionView, type TableAction, type TableActionKind } from '@/lib/table-action'
import type { ServiceRequestRow } from '@/lib/actions/service-requests'
import { serviceRequestSession } from '@/lib/service-request-queue'
import { bellIds, buildWorkQueue, type WorkFilter } from '@/lib/pos-work-queue'
import { watchOpenSessions } from '@/lib/open-sessions-watch'
import { watchStoreChanges } from '@/lib/store-changes'
import { expiredDebtSummary, ExpiredSessions } from './expired-sessions'
import { actionError, applyReloadError, type CashierError } from '@/lib/cashier-error-state'
import { BILL_EDIT_CONNECTION_ERROR, saveBillEdit, type BillEditResult } from '@/lib/pos-bill-history'
import { UNSURE_CLOSED_BANNER, type AddItemsResult } from '@/lib/pos-add-items'
import {
  arriveReservation,
  cancelStoreReservation,
  confirmReservation,
  createManualReservation,
  markReservationNoShow,
  moveReservationTables,
  snoozeReservationReminders,
  swapReservationTables,
  type ReservationRow,
} from '@/lib/actions/reservations'
import { RESERVATION_RELOAD_MS, watchReservationQueue } from '@/lib/reservation-queue-watcher'
import { createReservationReminderCoordinator, type ReminderStorage } from '@/lib/reservation-reminders'
import { resolveReservationCustomerCall, type ReservationCustomerCallTask } from '@/lib/actions/reservation-customer-calls'
import { readCustomerCalls, readDebtCustomers, readPreorderQueue, readStoreBankAccount } from '@/lib/pos-browser-reads'
import { buildCollectPayload } from '@/lib/collect-payment'
import {
  cancelPreorder,
  releaseReservationPreorder,
  requestReservationPreorderPrint,
  savePreorder,
  resolvePreorderWaste,
  type PreorderPrintKind,
  type ReservationPreorderRow,
} from '@/lib/actions/reservation-preorders'
import { buildTimeline, clock, timelineWindow, type ServingPeriod, type TimelineBar } from '@/lib/pos-timeline'
import { tableDot } from '@/lib/table-status'
import { cn } from '@/lib/utils'
import { heldTableIdsForReservationWindow } from '../reservations/reservation-table-picker'
import { useFloorLayout } from './use-floor-layout'
import FloorArrange from './floor-arrange'
import FloorGrid, { FloorGridFilters } from './floor-grid'
import FloorZoomControls from './floor-zoom-controls'
import {
  ALL_AREAS,
  buildGridGroups,
  effectivePickedTables,
  gridAreaCounts,
  gridStatusCounts,
  bookedReservationByTable,
  heldReservationByTable,
  tableInAreaFilter,
  type GridContext,
  type GridStatus,
} from '@/lib/pos-floor-grid'
import { usesLanes } from '@/lib/floor-lanes'
import { byTableName } from '@/lib/table-layout'
import { gridTileAction, walkInTableIds, gridTileView } from '@/lib/pos-grid-tile'
import { POS_VIEW_LABEL, type PinnableView, type PosView } from '@/lib/pos-view-pref'
import { clampZoom, readFloorZoom, writeFloorZoom } from '@/lib/floor-zoom'
import { usePosView } from './use-pos-view'
import DefaultViewPin from './default-view-pin'
import RejectOrderSheet from './reject-order-sheet'
import ManualOrderSheet, { type PosMenuCategory } from './manual-order-sheet'
import WalkInPicker from './walk-in-picker'
import ReservationPreorderPanel from './reservation-preorder-panel'
import { activePreorder, preorderPrintKind, snapshotToDraft } from '@/lib/reservation-preorder-draft'
import {
  beginReservationTablePick,
  cancelReservationTablePick,
  selectArrivedReservationSession,
  toggleReservationTable,
  type ReservationTablePick,
} from './reservation-pos-state'
import TimelineView from './timeline-view'
import ListView from './list-view'
import ReservationDetail from './reservation-detail'
import NewReservationSheet, { type NewReservationSubmit } from './new-reservation-sheet'
import { useNow } from './use-now'
import { useOnline } from './use-online'
import { usePrintStatus } from './use-print-status'
import PrintStatusBanner from './print-status-banner'
import OfflineBanner from './offline-banner'
import { useOfflineWatch } from './use-offline-watch'
import { outageOrders } from '@/lib/pos-offline-watch'
import { dismissPrintJobs, markPrintedInBrowser, retryPrintJob } from '@/lib/actions/print-jobs'
import { useServiceRequests } from './use-service-requests'
import WorkQueue from './work-queue'
import PosBillPanel, { FreeMergePanel, type PosPayment } from './bill-panel'
import TableActionPanel from './table-action-panel'
import SessionInfoDialog from './session-info-dialog'
import ConfirmDialog from './confirm-dialog'
import { useCashShift } from './use-cash-shift'
import ShiftControls, { ShiftStaleBanner, type ShiftRequest } from './shift-controls'
import { continueStaleShift } from '@/lib/actions/cash-shift'
import { isNoOpenShiftError, shouldClearNoShiftError } from '@/lib/cash-shift'

// Chip hàng đợi trên dải nền xanh than (Stitch P01): viền + chữ sáng cùng sắc, số tô đặc.
const QUEUE_CHIP: Record<StatusTone, { chip: string; count: string }> = {
  warning: { chip: 'border-amber-400/70 bg-amber-400/10 text-amber-300 hover:bg-amber-400/20', count: 'bg-amber-500 text-white' },
  critical: { chip: 'border-red-400/70 bg-red-400/10 text-red-300 hover:bg-red-400/20', count: 'bg-red-600 text-white' },
  success: { chip: 'border-emerald-400/70 bg-emerald-400/10 text-emerald-300 hover:bg-emerald-400/20', count: 'bg-emerald-600 text-white' },
  info: { chip: 'border-sky-400/70 bg-sky-400/10 text-sky-300 hover:bg-sky-400/20', count: 'bg-sky-600 text-white' },
  accent: { chip: 'border-orange-400/70 bg-orange-400/10 text-orange-300 hover:bg-orange-400/20', count: 'bg-orange-600 text-white' },
  neutral: { chip: 'border-slate-500 text-slate-200 hover:bg-slate-800', count: 'bg-slate-600 text-white' },
}

function browserStorage(): ReminderStorage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

function queueRange() {
  const now = Date.now()
  return {
    recentSince: new Date(now - 24 * 60 * 60 * 1000).toISOString(),
    futureUntil: new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString(),
  }
}

export default function PosClient({
  storeId,
  storeName,
  bankAccount,
  paymentTiming,
  servingHours,
  slotIntervalMinutes,
  planningHoldMinutes,
  initialFloor,
  initialFloorError,
  categories,
  initialSessions,
  canArrange,
  operatorEmail,
  operatorRoleLabel,
  initialError,
  initialRequests,
  initialRequestError,
  reservationsEnabled,
  initialReservations,
  initialReservationError,
  initialPreorders,
  initialPreorderError,
  initialCustomerCalls,
}: {
  storeId: string
  storeName: string
  bankAccount?: BankAccountFields | null
  paymentTiming: 'prepay' | 'postpay'
  servingHours: ServingPeriod[]
  /** Bước giờ đặt bàn (Cài đặt quán) — làm tròn giờ đặt bàn mới. */
  slotIntervalMinutes: number
  /** Khoảng giữ bàn của một đặt bàn (Cài đặt quán) — server cũng khoá bàn đúng khoảng này. */
  planningHoldMinutes: number
  initialFloor: FloorSnapshot | null
  initialFloorError: string | null
  categories: PosMenuCategory[]
  initialSessions: OpenTableSession[]
  /** Chỉ chủ quán sắp xếp sơ đồ (thu ngân, quản lý thì không) — việc cấu hình; server cũng chặn lưu. */
  canArrange: boolean
  /** Email người đang đăng nhập — hiện cạnh nhãn vai (operatorRoleLabel). */
  operatorEmail: string | null
  /** Nhãn vai lấy từ ROLE_LABEL (lib/auth/roles.ts): Chủ quán / Thu ngân / Quản lý. Thiếu thì suy từ canArrange như cũ. */
  operatorRoleLabel?: string
  initialError: string | null
  initialRequests: ServiceRequestRow[]
  initialRequestError: string | null
  reservationsEnabled: boolean
  initialReservations: ReservationRow[]
  initialReservationError: string | null
  initialPreorders: ReservationPreorderRow[]
  initialPreorderError: string | null
  initialCustomerCalls: ReservationCustomerCallTask[]
}) {
  // Một client Supabase trình duyệt cho cả trang: realtime + đọc định kỳ (lib/pos-browser-reads.ts).
  const supabase = useMemo(() => createClient(), [])
  const toast = useToast()
  // Hộp xác nhận trong app (thay window.confirm). `run` chỉ chạy khi thu ngân bấm nút xác nhận.
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string
    description?: string
    confirmLabel: string
    tone?: 'default' | 'danger'
    run: () => Promise<void>
  } | null>(null)
  // Mỗi lần mở hộp xác nhận chỉ cho bấm xác nhận MỘT lần: giữa lúc `busy=false` và lúc hộp đóng (sau reload)
  // nút sẽ bấm lại được, lần bấm thứ hai gửi lại và báo lỗi sai ngay sau toast thành công.
  const confirmFiredRef = useRef(false)
  useEffect(() => { confirmFiredRef.current = false }, [pendingConfirm])
  const floor = useFloorLayout(storeId, initialFloor, initialFloorError)
  // Mặt sàn chung: toạ độ là của cả quán nên mọi danh sách (Timeline, bàn trống, chuyển bàn…) xếp theo tên bàn.
  const onCanvas = floor.draft.mode === 'canvas'
  const placed = useMemo(() => onCanvas ? [...floor.draft.tables].sort(byTableName) : floor.draft.tables, [onCanvas, floor.draft.tables])
  const arrange = floor.arrange
  // Tab đang xem + màn mặc định của máy (localStorage, spec 2026-11-17 §5.1). null = chưa hydrate → khung chờ,
  // không vẽ Timeline rồi mới nhảy sang Sơ đồ. Bấm tab chỉ đổi tạm; chọn bàn cho đặt bàn ép tab rồi trả lại.
  const { view, defaultView, choose, pin, force, restore, reset } = usePosView()
  // Rời POS (điều hướng mềm) giữa lúc chọn bàn cho đặt bàn: quên tab đã ép, lần ép sau không trả về nhầm tab.
  useEffect(() => () => reset(), [reset])
  const [areaFilter, setAreaFilter] = useState<string>(ALL_AREAS)
  // Bộ lọc của lưới Sơ đồ: chỉ là state trong trang, không nhớ qua lần mở.
  const [gridArea, setGridArea] = useState<string>(ALL_AREAS)
  // Cỡ sơ đồ nhớ theo máy. Sơ đồ chỉ vẽ sau hydrate nên đọc thẳng localStorage không làm lệch HTML của máy chủ.
  const [floorZoom, setFloorZoom] = useState(() => readFloorZoom(browserStorage(), storeId))
  const changeFloorZoom = (value: number) => {
    const next = clampZoom(value)
    setFloorZoom(next)
    writeFloorZoom(browserStorage(), storeId, next)
  }
  const [gridStatus, setGridStatus] = useState<GridStatus>('all')
  const [gridQuery, setGridQuery] = useState('')
  const [workOpen, setWorkOpen] = useState(false)
  // Danh sách bàn hết hạn chưa thu: bình thường chỉ một dòng, bấm chip "Chưa thu" hoặc dòng đó mới xổ ra.
  const [debtOpen, setDebtOpen] = useState(false)
  const [volumeOpen, setVolumeOpen] = useState(false)
  const [workFilter, setWorkFilter] = useState<WorkFilter>('all')
  const serviceRequests = useServiceRequests(storeId, initialRequests, initialRequestError)
  const [selectedReservationId, setSelectedReservationId] = useState<string | null>(null)
  const clockNow = useNow()
  // null = đang hydrate (server chưa biết giờ trình duyệt); vùng phụ thuộc giờ chờ tới khi có.
  const now = clockNow ?? 0
  const [sessions, setSessions] = useState(initialSessions)
  const [error, setError] = useState<CashierError | null>(
    initialError || initialReservationError || initialPreorderError
      ? { source: 'reload', message: initialError ?? initialReservationError ?? initialPreorderError ?? 'Không tải được POS' }
      : null,
  )
  const [busy, setBusy] = useState(false)
  const [connected, setConnected] = useState(false)
  const online = useOnline()
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null)
  // Phiên đang sửa tên khách / ghi chú: giữ cả object để hộp không đóng khi danh sách phiên tải lại.
  const [infoSession, setInfoSession] = useState<OpenTableSession | null>(null)
  const [pickedSessionIds, setPickedSessionIds] = useState<Set<string>>(new Set())
  // Chế độ gộp bill: bấm thanh / ô bàn là thêm-bớt mâm, không cần giữ Ctrl (máy cảm ứng không có Ctrl).
  const [mergeMode, setMergeMode] = useState(false)
  // Chế độ "Ghép bàn trống" (Bố cục B): bấm nhiều bàn trống rồi ghép thành một mâm. Không bao giờ bật cùng mergeMode.
  const [freeMerge, setFreeMerge] = useState(false)
  const [newBooking, setNewBooking] = useState<{ table: { id: string; table_number: string } | null; arrivalAt: string } | null>(null)
  const [bookingBusy, setBookingBusy] = useState(false)
  const [bookingError, setBookingError] = useState<string | null>(null)
  const [pickedTableIds, setPickedTableIds] = useState<Set<string>>(new Set())
  // Giữ cả tên bàn: lần tải lại nền làm phiên biến mất (máy khác vừa đóng bàn) cũng không được làm mất hộp đang gửi dở.
  const [manualOrder, setManualOrder] = useState<{ sessionId: string; tableNumber: string } | null>(null)
  // "Khách lẻ": chọn bàn trống → chọn món. Bàn chỉ mở khi gửi món (mig 099).
  const [walkIn, setWalkIn] = useState<null | { step: 'pick' } | { step: 'menu'; tableId: string; tableNumber: string; fromGrid?: boolean }>(null)
  const [rejectingOrderId, setRejectingOrderId] = useState<string | null>(null)
  const [reservations, setReservations] = useState(initialReservations)
  const [preorders, setPreorders] = useState(initialPreorders)
  // Hộp "Chọn món" cho đặt bàn chưa đến. Chụp đặt bàn + đơn lúc MỞ: poll 5 giây không được đổi giỏ đang sửa,
  // và expected_revision phải là bản người dùng đã nhìn thấy (máy khác sửa xen thì server từ chối).
  const [foodPick, setFoodPick] = useState<null | { reservation: ReservationRow; preorder: ReservationPreorderRow | undefined }>(null)
  const [reservationPick, setReservationPick] = useState<ReservationTablePick | null>(null)
  // Đang chuyển / thêm / nhập / đổi bàn: bấm bàn đích trên Sơ đồ rồi xác nhận ở cột phải (lib/table-action.ts).
  const [tableAction, setTableAction] = useState<TableAction | null>(null)
  const [tableActionError, setTableActionError] = useState<string | null>(null)
  const sendingTableActionRef = useRef(false)
  // Đang bấm chọn bàn trên Sơ đồ cho một việc khác: mọi lối vào bill, gộp, ghép, xếp bàn đều khoá.
  const pickingTable = reservationPick !== null || tableAction !== null
  const [reminderBusy, setReminderBusy] = useState(false)
  const [reminderAudioUnlocked, setReminderAudioUnlocked] = useState(false)
  const [customerCalls, setCustomerCalls] = useState(initialCustomerCalls)
  const [customerCallBusy, setCustomerCallBusy] = useState(false)
  const reminders = useMemo(() => createReservationReminderCoordinator({
    storeId, storage: browserStorage(), now: Date.now, playBell: ringBellOnce,
  }), [storeId])
  const reportActionError = useCallback((message: string | null) => {
    setError(message ? actionError(message) : null)
  }, [])
  const printStatus = usePrintStatus(storeId)
  // Ca thu ngân (mig 122). Quán không bật "Bắt buộc mở ca" thì cashShift.state.required = false, POS như cũ.
  const cashShift = useCashShift(storeId)
  const [shiftRequest, setShiftRequest] = useState<ShiftRequest | null>(null)
  const [shiftContinueBusy, setShiftContinueBusy] = useState(false)
  // Ca đã mở (máy này mở xong, hoặc lần đọc ca thấy máy khác đã mở) → bỏ băng lỗi "Chưa mở ca" còn đứng
  // từ lần thu bị từ chối. Làm trong lúc vẽ (không qua effect); điều kiện tự tắt sau khi setError(null).
  if (shouldClearNoShiftError(error, cashShift.state)) setError(null)
  const onContinueShift = async () => {
    const shiftId = cashShift.state?.shift?.id
    if (!shiftId || shiftContinueBusy) return
    setShiftContinueBusy(true)
    try {
      const r = await continueStaleShift(shiftId).catch(() => ({ ok: false as const, error: 'Lỗi kết nối. Thử lại sau.' }))
      if (!r.ok) reportActionError(r.error)
      cashShift.reload()
    } finally {
      setShiftContinueBusy(false)
    }
  }
  // Phiếu đang chạy thao tác: khoá nút của phiếu đó (bấm đúp không tạo hai phiếu in lại)
  const [busyPrintJobs, setBusyPrintJobs] = useState<ReadonlySet<string>>(new Set())
  const [dismissingAllPrint, setDismissingAllPrint] = useState(false)
  const runPrintJobAction = async (jobId: string, run: (id: string) => Promise<{ ok: true } | { ok: false; error: string }>) => {
    if (busyPrintJobs.has(jobId)) return
    setBusyPrintJobs((s) => new Set(s).add(jobId))
    try {
      const r = await run(jobId).catch(() => ({ ok: false as const, error: 'Lỗi kết nối. Thử lại sau.' }))
      if (!r.ok) reportActionError(r.error)
    } finally {
      setBusyPrintJobs((s) => { const n = new Set(s); n.delete(jobId); return n })
      await printStatus.reload()
    }
  }
  const onDismissAllPrintJobs = async (jobs: { id: string }[]) => {
    if (dismissingAllPrint) return
    setDismissingAllPrint(true)
    try {
      const r = await dismissPrintJobs(jobs.map((j) => j.id)).catch(() => ({ ok: false as const, error: 'Lỗi kết nối. Thử lại sau.' }))
      if (!r.ok) reportActionError(r.error)
    } finally {
      setDismissingAllPrint(false)
      await printStatus.reload()
    }
  }

  // ─── Tải dữ liệu ─────────────────────────────────────────────────────────
  // Mỗi nguồn một bộ nghe, đều chung MỘT kênh và một nhịp hỏi bù của quán (lib/store-changes.ts).
  // `reload…()` = đọc lại ngay sau một thao tác, xong khi dữ liệu trên màn đã mới hơn lúc gọi.
  type Watcher = { refresh: () => Promise<void>; dispose: () => void }
  const sessionWatch = useRef<Watcher | null>(null)
  // router.refresh() đưa mảng mới xuống: chỉ dùng bản lúc vào trang, không dựng lại bộ nghe.
  const [firstSessions] = useState(initialSessions)
  const reservationWatch = useRef<Watcher | null>(null)
  const preorderWatch = useRef<Watcher | null>(null)
  const customerCallWatch = useRef<Watcher | null>(null)
  const reload = useCallback(async () => { await sessionWatch.current?.refresh() }, [])
  const reloadReservations = useCallback(async () => { await reservationWatch.current?.refresh() }, [])
  const reloadPreorders = useCallback(async () => { await preorderWatch.current?.refresh() }, [])
  const reloadCustomerCalls = useCallback(async () => { await customerCallWatch.current?.refresh() }, [])

  useEffect(() => {
    const onError = (message: string | null) => setError((current) => applyReloadError(current, message))
    const watcher = sessionWatch.current = watchOpenSessions({
      client: supabase, storeId, initial: firstSessions, onSessions: setSessions, onError, onConnected: setConnected,
    })
    return () => watcher.dispose()
  }, [storeId, supabase, firstSessions])

  useEffect(() => {
    if (!reservationsEnabled) return
    const onError = (message: string | null) => setError((current) => applyReloadError(current, message))
    const queue = reservationWatch.current = watchReservationQueue({
      client: supabase, storeId, range: queueRange, onRows: setReservations, onError,
    })
    const preorders = preorderWatch.current = watchStoreChanges({
      client: supabase, storeId, topics: ['dat_mon', 'dat_ban', 'so_do'], everyMs: RESERVATION_RELOAD_MS,
      load: async (_keys, stale) => {
        const result = await readPreorderQueue(supabase, storeId)
        if (stale()) return
        if (result.ok) setPreorders(result.rows)
        onError(result.ok ? null : result.error)
        return result.ok
      },
    })
    const calls = customerCallWatch.current = watchStoreChanges({
      client: supabase, storeId, topics: ['dat_ban'], everyMs: RESERVATION_RELOAD_MS,
      load: async (_keys, stale) => {
        const result = await readCustomerCalls(supabase, storeId)
        if (stale()) return
        if (result.ok) setCustomerCalls(result.value)
        else onError(result.error)
        return result.ok
      },
    })
    return () => { queue.dispose(); preorders.dispose(); calls.dispose() }
  }, [reservationsEnabled, storeId, supabase])

  const resolveCustomerCall = async (taskId: string, outcome: 'called' | 'unreachable') => {
    setCustomerCallBusy(true)
    const result = await resolveReservationCustomerCall(taskId, outcome)
    if (!result.ok) reportActionError(result.error)
    await reloadCustomerCalls()
    setCustomerCallBusy(false)
  }

  useEffect(() => {
    if (reservationsEnabled) reminders.sync(reservations, reminderAudioUnlocked)
  }, [reminders, reservations, reminderAudioUnlocked, reservationsEnabled])

  // Chuông: kêu đúng MỘT lần cho mỗi đơn chưa xác nhận / yêu cầu huỷ món đang chờ; ảnh chụp đầu tiên chỉ ghi nhận.
  const daKeu = useRef<Set<string> | null>(null)
  useEffect(() => {
    const dangCho = bellIds(sessions)
    if (daKeu.current === null) {
      daKeu.current = dangCho
      return
    }
    let coMoi = false
    for (const id of dangCho) if (!daKeu.current.has(id)) coMoi = true
    daKeu.current = dangCho
    if (coMoi) playBell()
  }, [sessions])

  // ─── Dữ liệu dẫn xuất ────────────────────────────────────────────────────
  const trayColors = useMemo(() => assignTrayColors(sessions), [sessions])
  const stateByTable = useMemo(() => {
    const m = new Map<string, { session: OpenTableSession; tray: TrayAssignment | undefined }>()
    for (const s of sessions) {
      if (s.status !== 'open') continue
      for (const t of s.tables) m.set(t.id, { session: s, tray: trayColors.get(s.session_id) })
    }
    return m
  }, [sessions, trayColors])

  const openSessions = sessions.filter((s) => s.status === 'open')
  const selected = sessions.find((s) => s.session_id === selectedSessionId) ?? null
  const pickedSessions = sessions.filter((s) => pickedSessionIds.has(s.session_id))
  // Bill đang hiện ở cột phải (đang gộp mà mới chọn một mâm thì là mâm đó).
  const shownSession = pickedSessions.length > 0 ? pickedSessions[0] : selected
  const freeTables = placed.filter((t) => !stateByTable.has(t.id))
  const freeTableIds = useMemo(() => new Set(placed.filter((t) => !stateByTable.has(t.id)).map((t) => t.id)), [placed, stateByTable])
  const pickReservation = reservationPick
    ? reservations.find((reservation) => reservation.reservationId === reservationPick.reservationId) ?? null
    : null
  const reservationBlockedTableIds = useMemo(() => pickReservation
    ? heldTableIdsForReservationWindow(reservations, pickReservation.reservationId, pickReservation.arrivalAt, pickReservation.planningHoldMinutes)
    : new Set<string>(), [reservations, pickReservation])
  // Bàn đang giữ cho khách đặt (đến − 60' ≤ now < đến + planningHoldMinutes): Map bàn → đặt bàn đến sớm nhất,
  // để ô bàn hiện giờ đặt và bấm ô mở đúng đặt bàn đó.
  const heldByTable = useMemo(() => heldReservationByTable(reservations, now), [reservations, now])
  // Đã đặt cho hôm nay: chỉ để tô màu + ghi giờ, tên khách trên ô; luật giữ bàn vẫn là heldByTable.
  const bookedByTable = useMemo(() => bookedReservationByTable(reservations, now), [reservations, now])
  // Bàn trống đang chọn CÒN hiệu lực (vẫn trống, không bị giữ cho khách đặt). Mọi chỗ đọc lựa chọn bàn trống
  // (bảng bàn trống, ghép mâm, viền ô) dùng tập này — pickedTableIds thô có thể còn bàn vừa có khách qua QR.
  const effectivePicked = useMemo(() => effectivePickedTables(pickedTableIds, freeTableIds, heldByTable), [pickedTableIds, freeTableIds, heldByTable])

  const tableActionData = useMemo(() => ({
    sessions, reservations, tables: placed, now,
    printedReservationIds: new Set(preorders.filter((p) => p.orderStatus !== 'cancelled' && p.releasedRevision > 0 && !p.needsPrint).map((p) => p.reservationId)),
  }), [sessions, reservations, placed, now, preorders])
  const actionView = useMemo(() => tableAction && tableActionView(tableAction, tableActionData), [tableAction, tableActionData])
  // Bàn trống ngoài khung giữ cho khách đặt, kèm giờ khách đặt muộn hơn trong ngày (nhắc trong hộp gọi món).
  // Bàn đã chọn vừa bị chiếm: ghi hẳn là "đã mất" để bàn đó trống lại cũng không tự được chọn lại.
  if (tableAction && actionView?.problem && !actionView.sourceGone && !busy && tableAction.target !== LOST_TARGET) {
    setTableAction({ ...tableAction, target: LOST_TARGET })
  }
  const moveTargets = useMemo(() => buildMoveTargets(freeTables, reservations, now), [freeTables, reservations, now])

  const timeWindow = useMemo(() => timelineWindow(servingHours, now), [servingHours, now])
  const timeline = useMemo(() => buildTimeline({
    tableIds: placed.map((t) => t.id),
    sessions,
    reservations,
    now,
    window: timeWindow,
  }), [placed, sessions, reservations, now, timeWindow])

  const sessionsById = useMemo(() => new Map(sessions.map((s) => [s.session_id, s])), [sessions])
  const reservationsById = useMemo(() => new Map(reservations.map((r) => [r.reservationId, r])), [reservations])
  const tableNames = useMemo(() => new Map(placed.map((t) => [t.id, t.table_number])), [placed])
  // Một thanh đại diện cho mỗi đặt bàn — cho Danh sách và cho thẻ chi tiết.
  const reservationBars = useMemo(() => {
    const seen = new Map<string, TimelineBar>()
    for (const bars of [...timeline.rows.values(), timeline.unassigned]) {
      for (const b of bars) if (b.reservationId && !seen.has(b.reservationId)) seen.set(b.reservationId, b)
    }
    return seen
  }, [timeline])

  // Cùng định nghĩa "Chưa phân khu" với lưới Sơ đồ (gồm bàn trỏ tới khu đã xoá) — hai tab đếm khớp nhau.
  const filteredTables = useMemo(() => {
    const known = new Set(floor.draft.areas.map((a) => a.id))
    return placed.filter((t) => tableInAreaFilter(t, areaFilter, known))
  }, [placed, areaFilter, floor.draft.areas])
  const visibleTableIds = useMemo(() => new Set(filteredTables.map((t) => t.id)), [filteredTables])

  // ─── Lưới Sơ đồ (spec 2026-11-17 §5.2–5.4) ───────────────────────────────
  const gridCtx = useMemo<GridContext>(() => {
    const sessionByTable = new Map<string, OpenTableSession>()
    for (const [tableId, st] of stateByTable) sessionByTable.set(tableId, st.session)
    return { sessionByTable, heldByTable, bookedByTable }
  }, [stateByTable, heldByTable, bookedByTable])
  // Phiên đang có yêu cầu gọi nhân viên — cùng cách khớp phiên/bàn với hàng Việc cần xử lý.
  const callingSessionIds = useMemo(() => {
    const ids = new Set<string>()
    for (const r of serviceRequests.requests) {
      const s = serviceRequestSession(r, sessions)
      if (s) ids.add(s.session_id)
    }
    return ids
  }, [serviceRequests.requests, sessions])
  const gridAreaItems = useMemo(() => gridAreaCounts(placed, floor.draft.areas), [placed, floor.draft.areas])
  // Khu đang lọc vừa bị xoá / gộp ở Sắp xếp bàn → về "Tất cả khu" thay vì lưới trống không nút nào sáng.
  const gridAreaFilter = gridAreaItems.some((a) => a.value === gridArea) ? gridArea : ALL_AREAS
  const gridGroups = useMemo(() => buildGridGroups({
    tables: placed, areas: floor.draft.areas, areaFilter: gridAreaFilter, status: gridStatus, query: gridQuery, ctx: gridCtx,
    order: onCanvas ? 'name' : 'place',
  }), [placed, floor.draft.areas, gridAreaFilter, gridStatus, gridQuery, gridCtx, onCanvas])
  // Xem "Tất cả" thì giữ chỗ từng bàn. Mặt sàn chung chỉ vẽ khi xem mọi khu; lọc một khu là lưới xếp liền.
  const keepsPlaces = usesLanes(gridStatus, gridQuery)
  const gridCounts = useMemo(() => gridStatusCounts(placed, floor.draft.areas, gridAreaFilter, gridCtx), [placed, floor.draft.areas, gridAreaFilter, gridCtx])

  const servingCount = openSessions.filter((s) => tableDot(s) === 'busy').length
  const bookedSoon = [...reservationBars.values()].filter((b) => b.state === 'booked').length

  // ─── Thao tác ────────────────────────────────────────────────────────────
  const sauKhiXong = async (msg?: string) => {
    setBusy(false)
    setSelectedSessionId(null)
    setPickedSessionIds(new Set())
    setPickedTableIds(new Set())
    if (msg) reportActionError(msg)
    else setError(null)
    await reload()
  }

  const chay = async (fn: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true)
    const res = await fn()
    if (!res.ok) {
      setBusy(false)
      reportActionError(res.error ?? 'Lỗi')
      return
    }
    await sauKhiXong()
  }

  // Một bàn hay gộp N mâm đều qua collect_table_bill (mig 112a). clientRequestId do màn Thanh toán giữ:
  // bấm lại sau lỗi / mất mạng gửi lại đúng mã, server không ghi khoản thứ hai.
  // runCollect không ném: mất mạng không làm kẹt busy. Lỗi → màn Thanh toán vẫn mở, giữ mã để bấm lại;
  // bill vừa đổi → tải lại để màn Thanh toán hiện số mới.
  const onPay = async (list: OpenTableSession[], payment: PosPayment) => {
    setBusy(true)
    // Khách nợ chỉ gửi khi có dòng ghi nợ (buildCollectPayload); không có thì đúng 4 tham số như trước.
    const { debtCustomer, printBill, ...rest } = payment
    const sessionIds = list.map((s) => s.session_id)
    const out = await runCollect(() => collectTableBill({ sessionIds, ...rest, ...buildCollectPayload(rest.lines, debtCustomer) }))
    if (out.kind !== 'done') {
      setBusy(false)
      reportActionError(out.error)
      // Quán bật ca mà chưa có ca (mig 122): mở luôn hộp Mở ca, thu ngân mở xong bấm thu lại (cùng mã, không trùng).
      if (isNoOpenShiftError(out.error)) {
        setShiftRequest({ kind: 'open', n: Date.now() })
        cashShift.reload()
      }
      if (out.kind === 'stale') await reload()
      return
    }
    // Gộp bill đã thu xong → tự thoát chế độ gộp, không bắt thu ngân bấm "Thoát gộp bill".
    setMergeMode(false)
    // In chạy nền: máy in hỏng hay chậm không giữ màn thu tiền. "Đã thu từ trước" vẫn in, vì lần trước có thể mất
    // mạng nên chưa kịp in; thừa một tờ còn hơn khách không có hoá đơn.
    const printing = printBill ? printPaidBill(sessionIds, printDocument) : null
    await sauKhiXong(out.message ?? undefined)
    const slipError = await printing
    if (slipError) reportActionError(paidBillFailure(slipError))
    else if (!out.message) toast({ tone: 'success', title: printBill ? 'Đã chốt bill, đang in hoá đơn' : 'Đã chốt bill' })
  }

  const doReset = async (s: OpenTableSession) => {
    setBusy(true)
    const res = await closeTableSession(s.session_id, 'staff_reset')
    setPendingConfirm(null) // đóng hộp ngay khi có kết quả, không đợi reload
    if (!res.ok) {
      setBusy(false)
      reportActionError(res.error)
      return
    }
    await sauKhiXong(res.ordersLeftInKitchen > 0
      ? `Đã bỏ bàn. Còn ${res.ordersLeftInKitchen} món đã vào bếp — vẫn nằm ở màn bếp, xử lý tay.`
      : undefined)
  }

  const onReset = (s: OpenTableSession) => {
    setPendingConfirm({
      title: `Bỏ bàn ${s.table_number}?`,
      description: 'Đơn chưa nấu và chưa thu tiền sẽ bị huỷ.',
      confirmLabel: 'Bỏ bàn',
      tone: 'danger',
      run: () => doReset(s),
    })
  }

  const onPrintOrder = (orderId: string) => {
    // Lỗi xếp hàng (chế độ phần mềm in) báo cho thu ngân
    void printDocument(reprintRequest(orderId)).then((r) => { if (!r.ok) reportActionError(r.error) })
  }

  const onConfirmOrder = async (orderId: string) => {
    setBusy(true)
    try {
      const res = await confirmAndPrint(orderId, { confirmOrder, printDocument })
      if (!res.ok) {
        reportActionError(res.error)
        return
      }
      if (res.printError) reportActionError(`Đơn đã duyệt nhưng chưa tạo được phiếu in: ${res.printError}. Bấm In lại ở lượt này.`)
      else if (res.already) reportActionError('Đơn này đã được xác nhận trước đó.')
      await reload()
    } catch {
      reportActionError('Lỗi kết nối. Kiểm tra trạng thái đơn rồi thử lại.')
    } finally {
      setBusy(false)
    }
  }

  const onRejectOrder = async (orderId: string, reason: OrderRejectReason, note: string | null) => {
    setBusy(true)
    try {
      const res = await rejectOrder(orderId, reason, note)
      if (!res.ok) {
        reportActionError(res.error)
        return false
      }
      if (res.already) reportActionError('Đơn này đã được từ chối trước đó.')
      await reload()
      return true
    } catch {
      reportActionError('Lỗi kết nối. Kiểm tra trạng thái đơn rồi thử lại.')
      return false
    } finally {
      setBusy(false)
    }
  }

  // Ref chặn bấm đúp: lần gửi thứ hai sẽ báo "đã được xử lý" ngay sau khi lần đầu thành công.
  const decidingVoidRef = useRef(false)
  const onDecideVoid = async (requestId: string, approve: boolean, print: boolean) => {
    if (decidingVoidRef.current) return
    decidingVoidRef.current = true
    setBusy(true)
    try {
      const res = approve
        ? await decideAndPrint(requestId, print, { decideItemVoid, printDocument })
        : await decideItemVoid(requestId, false).catch(() => ({ ok: false as const, error: BILL_EDIT_CONNECTION_ERROR }))
      if (!res.ok) reportActionError(res.error)
      else if ('printError' in res && res.printError) reportActionError(voidSlipFailure(res.printError))
      // Lỗi cũng tải lại: máy khác vừa xử lý, hoặc mất mạng sau khi server đã lưu.
      await reloadAfterItems()
    } finally {
      decidingVoidRef.current = false
      setBusy(false)
    }
  }

  // Phiếu huỷ in nền sau khi món đã bỏ: lỗi in lên băng của trang, hộp vẫn đóng như bỏ món thành công.
  const reportSlip = (slip: Promise<string | null>, failure: (error: string) => string) => {
    void slip.then((slipError) => { if (slipError) reportActionError(failure(slipError)) })
  }

  const onPrint = (list: OpenTableSession[]) => {
    void printDocument({ kind: 'bill', sessionIds: list.map((s) => s.session_id) }).then((r) => { if (!r.ok) reportActionError(r.error) })
  }

  const reloadAfterItems = () => reload().catch((e) => console.warn(e))

  // Món đã lưu: in (nếu chọn), báo kết quả, rồi tải lại bill. Chạy nền SAU khi hộp đã đóng, không ném: lỗi ở đây
  // không được trông như thêm món thất bại. In trước để tải chậm không làm chậm phiếu.
  const afterItemsSaved = async (orderId: string, print: boolean) => {
    if (!print) toast({ tone: 'success', title: 'Đã thêm món' })
    else {
      const printError = await printAddedItems(orderId, printDocument)
      if (printError) reportActionError(`Đã thêm món nhưng chưa in được phiếu: ${printError}. Bấm In lại ở tab Lịch sử.`)
      else toast({ tone: 'success', title: 'Đã thêm món. Không thấy phiếu ra thì bấm In lại ở tab Lịch sử' })
    }
    await reloadAfterItems()
  }

  // Lỗi (kể cả ném vì mất mạng) để hộp thêm món tự hiện, không đẩy lên băng lỗi của trang.
  const onWalkIn = async (tableId: string, items: PosManualItem[], clientRequestId: string, print: boolean): Promise<AddItemsResult> => {
    setBusy(true)
    try {
      const res = await walkInOrder(tableId, items, clientRequestId)
      if (!res.ok) return res
      // Chọn bàn vừa mở NGAY lúc này (bill hiện khi tải lại xong) để thấy món + thu tiền. Không chờ in / tải lại rồi mới
      // chọn: lúc đó thu ngân có thể đã mở bill khác và bị kéo đi.
      setSelectedReservationId(null)
      setPickedTableIds(new Set()) // bàn trống vừa chọn ở Sơ đồ nay đã có phiên
      setFreeMerge(false)
      setSelectedSessionId(res.sessionId)
      void afterItemsSaved(res.orderId, print)
      return { ok: true }
    } finally {
      setBusy(false)
    }
  }

  const onAddManualItems = async (sessionId: string, items: PosManualItem[], clientRequestId: string, print: boolean): Promise<AddItemsResult> => {
    setBusy(true)
    try {
      const res = await addManualItems(sessionId, items, clientRequestId)
      if (!res.ok) return res
      void afterItemsSaved(res.orderId, print)
      return { ok: true }
    } finally {
      setBusy(false)
    }
  }

  // Đóng hộp khi chưa rõ món đã lưu hay chưa: mở hộp lại là mã mới, nên phải nhắc xem bill trước.
  const onCloseUnsureItems = () => {
    reportActionError(UNSURE_CLOSED_BANNER)
    void reloadAfterItems()
  }

  const onVoidOrderItem = async (orderItemId: string, voidType: 'cancelled' | 'gift', reason: string, print: boolean): Promise<BillEditResult> => {
    setBusy(true)
    try {
      return await saveBillEdit(async () => {
        const res = await voidOrderItem(orderItemId, voidType, reason)
        if (res.ok && print) reportSlip(printVoidSlip(orderItemId, null, printDocument), voidSlipFailure)
        return res
      }, reload)
    } finally {
      setBusy(false)
    }
  }

  const onSetItemQuantity = async (orderItemId: string, quantity: number, reason: string, print: boolean): Promise<BillEditResult> => {
    setBusy(true)
    try {
      return await saveBillEdit(async () => {
        const res = await setOrderItemQuantity(orderItemId, quantity, reason)
        if (res.ok && print) reportSlip(printQuantityCut(orderItemId, res.changeId, printDocument), quantitySlipFailure)
        return res
      }, reload)
    } finally {
      setBusy(false)
    }
  }

  // Giảm giá cả bill (mig 107). Panel bill GIỮ NGUYÊN phiên (giống onSetItemQuantity): lưu xong chỉ tải lại.
  // Một phiên → RPC một phiên; gộp bill → RPC nhiều phiên trong một giao dịch. Lỗi RPC (giảm quá tiền hàng,
  // phiên đã đóng...) hiện nguyên văn tiếng Việt ngay trong hộp giảm giá.
  const onSetDiscount = async (sessionIds: string[], d: BillDiscount): Promise<BillEditResult> => {
    setBusy(true)
    try {
      return await saveBillEdit(
        () => sessionIds.length === 1 ? setSessionDiscount(sessionIds[0], d) : setSessionsDiscount(sessionIds, d),
        reload,
      )
    } finally {
      setBusy(false)
    }
  }

  const onRestoreOrderItem = async (orderItemId: string) => {
    setBusy(true)
    try {
      const res = await restoreOrderItem(orderItemId)
      if (!res.ok) reportActionError(res.error)
      else await reload()
    } catch {
      reportActionError('Lỗi kết nối. Kiểm tra lại bill trước khi thao tác tiếp.')
    } finally {
      setBusy(false)
    }
  }

  // Chọn bàn cho đặt bàn chỉ làm được trên Sơ đồ (bấm ô bàn) — hệ thống ép sang tab đó (không ghi màn mặc định),
  // xong / huỷ chọn bàn thì restore() về đúng tab đang đứng trước đó.
  const beginReservationConfirm = (reservation: ReservationRow) => {
    if (arrange) { reportActionError('Lưu hoặc hủy sắp xếp bàn trước khi xử lý đặt bàn.'); return }
    const next = beginReservationTablePick({ selectedSessionId, pickedSessionIds, pickedTableIds, reservationPick }, reservation)
    setReservationPick(next.reservationPick)
    setFreeMerge(false)
    setPickedTableIds(new Set())
    setSelectedReservationId(null)
    setWorkOpen(false)
    force('floor')
  }

  // Trả tab đã bị ép; quay về tab khác Sơ đồ thì bỏ chọn bàn trống (Timeline / Danh sách không chọn bàn trống được).
  const restoreView = () => {
    const back = restore()
    if (back !== null && back !== 'floor') setPickedTableIds(new Set())
  }

  // ─── Thao tác bàn: chuyển / thêm / nhập / đổi bàn khách đặt ───────────────
  const beginTableAction = (kind: TableActionKind, sourceId: string) => {
    if (arrange || pickingTable || busy) return
    setFreeMerge(false)
    setMergeMode(false)
    setPickedTableIds(new Set())
    setWorkOpen(false)
    // Đang lọc khu / trạng thái / tìm bàn thì bàn đích có thể bị giấu (màn nhỏ còn ẩn luôn hàng lọc).
    setGridArea(ALL_AREAS)
    setGridStatus('all')
    setGridQuery('')
    setTableActionError(null)
    setTableAction({ kind, sourceId, fromTableId: null, target: null })
    force('floor')
  }

  const endTableAction = () => {
    if (!tableAction) return
    setTableAction(null)
    setTableActionError(null)
    restoreView()
  }

  // Xong thì bill / khung đặt bàn vẫn mở để thấy bàn mới; nhập bàn thì mở mâm nhận. Lỗi thì ở lại, hiện trong cột phải.
  const confirmTableAction = async () => {
    const review = actionView?.review
    if (!tableAction || !review || !actionView.target || sendingTableActionRef.current) return
    const { kind, sourceId, fromTableId } = tableAction
    const target = actionView.target
    const send = (): Promise<{ ok: boolean; error?: string }> => {
      switch (kind) {
        case 'move': {
          const session = sessionsById.get(sourceId)!
          const from = fromTableId ?? (session.tables.length === 1 ? session.tables[0].id : null)
          return from ? moveSessionTable(sourceId, from, target) : moveSessionToTable(sourceId, target)
        }
        case 'add': return addTableToSession(sourceId, target)
        case 'join': return mergeSessionIntoTray(sourceId, target)
        case 'resSwap': return swapReservationTables(reservationsById.get(sourceId)!, reservationsById.get(target)!)
        case 'resMove': return moveReservationTables(reservationsById.get(sourceId)!, review.tableIds)
      }
    }
    sendingTableActionRef.current = true
    setBusy(true)
    setTableActionError(null)
    try {
      const res = await send().catch(() => ({ ok: false, error: 'Lỗi kết nối. Xem lại sơ đồ trước khi thử lại.' }))
      if (res.ok) {
        toast({ tone: 'success', title: review.done })
        endTableAction()
        if (kind === 'join') setSelectedSessionId(target)
      } else {
        // Rớt mạng thì có thể server ĐÃ làm xong: bắt chọn lại trên dữ liệu mới, không để nút cũ sáng chờ bấm lần hai.
        setTableAction((a) => a && { ...a, target: null })
        setTableActionError(res.error ?? 'Lỗi')
      }
      await Promise.all([reload(), ...(reservationsEnabled ? [reloadReservations(), reloadPreorders()] : [])])
    } finally {
      sendingTableActionRef.current = false
      setBusy(false)
    }
  }

  // Esc thoát thao tác bàn, trừ khi đang gửi hoặc có hộp thoại đang mở (Esc là của hộp đó).
  const cancelTableActionRef = useRef(endTableAction)
  useEffect(() => { cancelTableActionRef.current = endTableAction })
  const actionActive = tableAction !== null
  useEffect(() => {
    if (!actionActive) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || sendingTableActionRef.current || document.querySelector('[role="dialog"]')) return
      cancelTableActionRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [actionActive])

  const onReleasePreorder = async (row: ReservationPreorderRow) => {
    setBusy(true)
    const result = await releaseReservationPreorder(row.orderId, row.revision)
    setBusy(false)
    if (!result.ok) { reportActionError(result.error); return result }
    await Promise.all([reloadPreorders(), reload()])
    return result
  }

  // Bấm in hai lần liền: lượt đầu còn đang duyệt / tạo phiếu thì bỏ lượt sau (hai máy cùng bấm thì server chặn, mig 154).
  const printingPreorderRef = useRef(false)
  const onPrintPreorder = async (row: ReservationPreorderRow, kind: PreorderPrintKind, reason?: string) => {
    if (printingPreorderRef.current) return { ok: false as const, error: 'Đang in phiếu này, chờ một chút.' }
    printingPreorderRef.current = true
    try { return await printPreorder(row, kind, reason) } finally { printingPreorderRef.current = false }
  }
  const printPreorder = async (row: ReservationPreorderRow, kind: PreorderPrintKind, reason?: string) => {
    if (row.needsReview) {
      const released = await onReleasePreorder(row)
      if (!released.ok) return released
    }
    const latest = await readPreorderQueue(supabase, storeId)
    const fresh = latest.ok ? latest.rows.find((item) => item.orderId === row.orderId) ?? row : row
    const printKind = preorderPrintKind(kind, row, fresh)
    let result = await requestReservationPreorderPrint(fresh.orderId, fresh.releasedRevision, printKind, undefined, reason)
    // Đã in bản cũ, duyệt bản mới nhưng lần in trước hỏng: hàng chờ không cho biết đã có phiếu gốc, chỉ server biết.
    // Bản hiện tại đã có phiếu (máy khác vừa in) thì server từ chối luôn phiếu điều chỉnh (mig 154) — không ra phiếu thứ hai.
    if (!result.ok && printKind === 'original' && result.error.startsWith('Phiếu gốc đã có')) {
      result = await requestReservationPreorderPrint(fresh.orderId, fresh.releasedRevision, 'adjustment', undefined, reason)
    }
    if (!result.ok) { reportActionError(result.error); return result }
    if (result.printJobId) {
      const printed = await printDocument({ kind: 'preorder_job', jobId: result.printJobId })
      if (!printed.ok) reportActionError(printed.error)
    } else reportActionError('Phiếu đã tạo nhưng chưa có mã in. Mở lại từ POS để in.')
    await reloadPreorders()
    return result
  }

  // "Lưu & in 2 liên" ở hộp Chọn món: món đã lưu và hộp đã đóng, nên lỗi in lên băng của trang và chỉ chỗ in lại.
  const printSavedPreorder = async (reservationId: string) => {
    const fail = (error: string) => reportActionError(`Đã lưu món đặt trước nhưng chưa in được phiếu: ${error.replace(/\.$/, '')}. Bấm Duyệt & in ở khung đặt bàn.`)
    try {
      const latest = await readPreorderQueue(supabase, storeId)
      if (!latest.ok) { fail(latest.error); return }
      const row = activePreorder(latest.rows, reservationId)
      if (!row) { fail('không tìm thấy món vừa lưu'); return }
      const printed = await onPrintPreorder(row, 'original')
      if (!printed.ok) fail(printed.error)
    } catch {
      fail('mất kết nối')
    } finally {
      await reloadPreorders()
    }
  }

  const onResolvePreorderWaste = async (row: ReservationPreorderRow, reason: string) => {
    setBusy(true)
    const result = await resolvePreorderWaste(row.orderId, reason)
    setBusy(false)
    if (!result.ok) reportActionError(result.error)
    else await reloadPreorders()
    return result
  }

  const toggleReservationPickTable = (tableId: string) => {
    const next = toggleReservationTable({ selectedSessionId, pickedSessionIds, pickedTableIds, reservationPick }, tableId)
    setReservationPick(next.reservationPick)
  }

  const cancelReservationPick = () => {
    const next = cancelReservationTablePick({ selectedSessionId, pickedSessionIds, pickedTableIds, reservationPick })
    setReservationPick(next.reservationPick)
    restoreView()
  }

  const confirmReservationFromPos = async () => {
    if (!pickReservation || !reservationPick || reservationPick.tableIds.size === 0) {
      reportActionError('Chọn ít nhất một bàn cho khách.')
      return
    }
    setBusy(true)
    const result = await confirmReservation(pickReservation.reservationId, [...reservationPick.tableIds])
    if (!result.ok) {
      setBusy(false)
      reportActionError(result.error)
      return
    }
    setReservationPick(null)
    restoreView()
    await Promise.all([reload(), reloadReservations()])
    setBusy(false)
  }

  const arriveReservationFromPos = async (reservation: ReservationRow) => {
    if (arrange) { reportActionError('Lưu hoặc hủy sắp xếp bàn trước khi nhận khách.'); return }
    setBusy(true)
    exitFreeMerge() // mở mâm xong phải thấy bill, không bị bảng Ghép bàn trống che
    const result = await arriveReservation(reservation.reservationId)
    if (!result.ok) {
      setBusy(false)
      reportActionError(result.error)
      return
    }
    await Promise.all([reload(), reloadReservations()])
    if (!result.reservation.sessionId) {
      setBusy(false)
      reportActionError('Đã nhận khách nhưng chưa tìm thấy phiên bàn. Tải lại POS rồi thử mở bill.')
      return
    }
    const next = selectArrivedReservationSession(
      { selectedSessionId, pickedSessionIds, pickedTableIds, reservationPick },
      result.reservation.sessionId,
    )
    setSelectedReservationId(null)
    setSelectedSessionId(next.selectedSessionId)
    setPickedSessionIds(next.pickedSessionIds)
    setPickedTableIds(next.pickedTableIds)
    setReservationPick(next.reservationPick)
    if (reservationPick) restoreView() // đang chọn bàn cho đặt bàn thì trả tab đã bị ép
    setBusy(false)
  }

  const dueReminders = reminders.due(reservations)

  // Đặt bàn tạo tay luôn ở trạng thái chờ duyệt; có chọn bàn trong form thì xác nhận giữ các bàn đó ngay.
  // Bước 2 lỗi (bàn vừa bị giữ ở máy khác…) → đặt bàn vẫn nằm ở "Chưa xếp bàn", báo rõ cho thu ngân.
  const submitNewBooking = async ({ tableIds, ...values }: NewReservationSubmit) => {
    if (!newBooking) return
    setBookingBusy(true)
    setBookingError(null)
    try {
      const created = await createManualReservation({ ...values, zaloUserId: null })
      if (!created.ok) { setBookingError(created.error); return }
      const id = created.reservation.reservationId
      let warning: string | null = null
      if (tableIds.length > 0) {
        const confirmed = await confirmReservation(id, tableIds)
        const names = tableIds.map((tableId) => tableNames.get(tableId) ?? 'bàn').join(', ')
        if (!confirmed.ok) warning = `Đã tạo đặt bàn nhưng chưa giữ được ${names}: ${confirmed.error}. Đặt bàn đang ở hàng Chưa xếp bàn.`
      }
      await reloadReservations()
      setNewBooking(null)
      exitFreeMerge()
      setSelectedSessionId(null)
      setPickedSessionIds(new Set())
      setSelectedReservationId(id)
      if (warning) reportActionError(warning)
    } catch {
      setBookingError('Lỗi kết nối. Kiểm tra trang Đặt bàn trước khi tạo lại để tránh trùng.')
    } finally {
      setBookingBusy(false)
    }
  }

  const reservationAction = async (fn: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true)
    try {
      const result = await fn()
      if (!result.ok) { reportActionError(result.error ?? 'Lỗi'); return }
      setSelectedReservationId(null)
      await Promise.all([reloadReservations(), reload()])
    } catch {
      reportActionError('Lỗi kết nối. Kiểm tra trạng thái đặt bàn rồi thử lại.')
    } finally {
      setBusy(false)
    }
  }

  const noShowReservation = (r: ReservationRow) => {
    if (!confirm(`Báo ${r.customerName} không đến? Bàn giữ cho khách sẽ được nhả.`)) return
    void reservationAction(() => markReservationNoShow(r.reservationId))
  }

  const snoozeReminders = async (reservationIds: string[], minutes: 10 | 15 | 30) => {
    if (reservationIds.length === 0) return
    setReminderBusy(true)
    reportActionError(null)
    try {
      const result = await snoozeReservationReminders(reservationIds, minutes)
      if (!result.ok) {
        reportActionError(result.error)
        return
      }
      await reloadReservations()
    } catch {
      reportActionError('Lỗi kết nối. Kiểm tra mạng rồi thử lại.')
    } finally {
      setReminderBusy(false)
    }
  }

  const unlockAllBells = () => {
    void unlockBell().then((unlocked) => { if (unlocked) setReminderAudioUnlocked(true) })
  }

  const selectSession = (id: string, additive: boolean) => {
    if (arrange || pickingTable) return
    setFreeMerge(false)
    setSelectedReservationId(null)
    setWorkOpen(false)
    if (additive || mergeMode) {
      // Mâm đang mở bill tính là mâm đầu tiên của nhóm gộp — trước đây bị rơi mất, phải bấm lại.
      const seed = selectedSessionId
      setPickedSessionIds((prev) => {
        const next = new Set(prev)
        if (next.size === 0 && seed && seed !== id) next.add(seed)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      })
      setSelectedSessionId(null)
      return
    }
    setSelectedSessionId(id)
    setPickedSessionIds(new Set())
    setPickedTableIds(new Set())
  }

  const selectReservation = (id: string) => {
    if (arrange || pickingTable) return
    setFreeMerge(false)
    setSelectedSessionId(null)
    setPickedSessionIds(new Set())
    setPickedTableIds(new Set())
    setWorkOpen(false)
    setSelectedReservationId(id)
  }

  // Từ thẻ Việc cần xử lý cũng mở luôn khung đặt bàn, để lưu xong thấy ngay món như một bill.
  const openReservationFood = (id: string) => {
    if (arrange || pickingTable) return
    const reservation = reservationsById.get(id)
    if (reservation?.status !== 'confirmed') return
    selectReservation(id)
    setFoodPick({ reservation, preorder: activePreorder(preorders, id) })
  }
  const canPickFood = paymentTiming === 'postpay'

  // Bấm bàn trống ở chế độ Ghép bàn trống: thêm / bớt bàn khỏi nhóm chọn. enterFreeMerge = vào chế độ bằng Ctrl+bấm.
  const pickFreeTable = (tableId: string, enterFreeMerge: boolean) => {
    if (enterFreeMerge) {
      setSelectedSessionId(null)
      setSelectedReservationId(null)
      setPickedSessionIds(new Set())
      setWorkOpen(false)
      setMergeMode(false)
      setFreeMerge(true)
    }
    // Bỏ bàn đã hết hiệu lực trước khi thêm/bớt, để ghép mâm không gửi bàn vừa có khách.
    setPickedTableIds((prev) => {
      const next = effectivePickedTables(prev, freeTableIds, heldByTable)
      if (next.has(tableId)) next.delete(tableId)
      else next.add(tableId)
      return next
    })
  }

  // Bấm bàn trống (không ghép): mở thẳng hộp gọi món như nút Khách lẻ. Bàn chỉ mở phiên khi gửi món (mig 099);
  // bàn vừa có khách QR thì server từ chối và báo lỗi, giống luồng Khách lẻ.
  const orderFreeTable = (tableId: string) => {
    if (busy) return
    const table = freeTables.find((t) => t.id === tableId)
    if (!table) return
    setSelectedSessionId(null)
    setSelectedReservationId(null)
    setPickedSessionIds(new Set())
    setWorkOpen(false)
    setWalkIn({ step: 'menu', tableId: table.id, tableNumber: table.table_number, fromGrid: true })
  }

  // Bấm ô bàn trên lưới Sơ đồ — quyết định ở hàm thuần gridTileAction (lib/pos-grid-tile.ts).
  const onGridTile = (tableId: string, modifier: boolean) => {
    if (arrange) return
    if (tableAction && actionView) {
      if (busy) return
      setTableActionError(null)
      setTableAction(pickTable(tableAction, actionView, tableId))
      return
    }
    const action = gridTileAction(tableId, {
      ctx: gridCtx,
      mode: reservationPick ? 'reservation' : 'normal',
      mergeMode,
      freeMerge,
      modifier,
      reservationBlocked: reservationBlockedTableIds.has(tableId),
    })
    switch (action.kind) {
      case 'session': selectSession(action.sessionId, action.additive); return
      case 'reservation': selectReservation(action.reservationId); return
      case 'reservation-pick': toggleReservationPickTable(action.tableId); return
      case 'order-free': orderFreeTable(action.tableId); return
      case 'pick-free': pickFreeTable(action.tableId, action.enterFreeMerge); return
      case 'none': return
    }
  }

  // Bấm tab: chỉ đổi tạm (không ghi màn mặc định). Khoá như cũ khi đang sắp xếp / chọn bàn cho đặt bàn.
  // Rời Sơ đồ thì bỏ chọn bàn trống — Timeline / Danh sách không chọn bàn trống được.
  const switchView = (value: PosView) => {
    // Bấm lại tab đang đứng không làm gì — nhất là lúc chọn bàn cho đặt bàn: choose() sẽ xoá tab cần trả về.
    if (value === view) return
    if (arrange && value !== 'floor') return
    if (pickingTable && value !== 'floor') return
    if (value !== 'floor') { setPickedTableIds(new Set()); setFreeMerge(false) }
    choose(value)
  }

  const pinView = (v: PinnableView) => {
    if (pin(v)) toast({ tone: 'success', title: `Máy này sẽ mở POS bằng ${POS_VIEW_LABEL[v]}` })
    else toast({ tone: 'error', title: 'Không lưu được trên máy này' })
  }

  // Giờ đến mặc định của đặt bàn mới: làm tròn lên theo bước giờ đặt bàn (tối thiểu 5').
  const roundedArrival = () => {
    const step = Math.max(5, slotIntervalMinutes) * 60_000
    return new Date(Math.ceil(Date.now() / step) * step).toISOString()
  }

  const dongBill = () => {
    setSelectedSessionId(null)
    setPickedSessionIds(new Set())
    setPickedTableIds(new Set())
    setMergeMode(false)
    setFreeMerge(false)
  }

  const beginMerge = () => {
    setSelectedReservationId(null)
    setWorkOpen(false)
    setPickedTableIds(new Set())
    setPickedSessionIds(selectedSessionId ? new Set([selectedSessionId]) : new Set())
    setSelectedSessionId(null)
    setFreeMerge(false)
    setMergeMode(true)
  }

  // Vào chế độ Ghép bàn trống từ nút thanh trên: đóng bill / chi tiết đặt bàn / ngăn việc, cột phải thành bảng ghép.
  const beginFreeMerge = () => {
    dongBill()
    setSelectedReservationId(null)
    setWorkOpen(false)
    setFreeMerge(true)
  }

  const exitFreeMerge = () => {
    setFreeMerge(false)
    setPickedTableIds(new Set())
  }

  const freeMergeButton = view === 'floor' && freeTables.filter((t) => !heldByTable.has(t.id)).length >= 2 && !arrange && !pickingTable && !mergeMode && !freeMerge ? (
    <Button icon={<Layers />} onClick={beginFreeMerge} className="min-h-9 md:min-h-9">Ghép bàn</Button>
  ) : null

  const mergeButton = openSessions.length > 1 && !arrange && !pickingTable && !mergeMode ? (
    <Button icon={<Layers />} onClick={beginMerge} className="min-h-9 border-slate-900 bg-slate-900 text-white hover:bg-slate-800 hover:text-white md:min-h-9">Gộp bill</Button>
  ) : null

  // Nút Sắp xếp bàn / Lưu sơ đồ (chỉ chủ quán). Ngoài lúc sắp xếp nó nằm ở thanh trên (cạnh Ghép bàn trống); lúc sắp xếp ở hàng tab.
  // Lưới đang lọc một khu thật → mở sẵn khu đó trong màn sắp xếp (spec 2026-11-17 §5.6).
  const arrangeButton = (
    <Button
      variant={arrange ? 'primary' : 'outline'}
      icon={arrange ? <Check /> : <ArrowLeftRight />}
      isLoading={floor.saving}
      disabled={!floor.ready || pickingTable}
      onClick={() => {
        if (arrange) {
          // Lưu hỏng thì vẫn ở màn xếp bàn, lỗi hiện trong đó; ở đây chỉ báo khi đã về màn bán hàng.
          void floor.save().then((r) => { if (r?.ok) toast({ tone: 'success', title: 'Đã lưu sơ đồ' }) })
          return
        }
        if (floor.draft.areas.some((a) => a.id === gridAreaFilter)) floor.setAreaId(gridAreaFilter)
        void floor.begin().then((r) => { if (r && !r.ok) reportActionError(r.error) })
        dongBill() // cũng tắt Ghép bàn trống + bỏ chọn bàn
        setSelectedReservationId(null)
      }}
    >
      {reservationPick ? 'Đang chọn bàn đặt trước' : arrange ? 'Lưu sơ đồ' : 'Xếp bàn'}
    </Button>
  )

  const openWork = (filter: WorkFilter = 'all') => {
    if (sendingTableActionRef.current) return
    endTableAction()
    dongBill()
    setSelectedReservationId(null)
    setWorkFilter(filter)
    setWorkOpen(true)
  }

  const resolveRequest = async (id: string) => {
    const message = await serviceRequests.resolve(id)
    if (message) reportActionError(message)
  }

  const openQueueSession = (sessionId: string) => {
    if (arrange || pickingTable) { reportActionError('Hoàn tất chọn bàn hoặc sắp xếp bàn trước khi mở bill.'); return }
    selectSession(sessionId, false)
  }

  const workItems = buildWorkQueue({
    sessions,
    requests: serviceRequests.requests.map((r) => ({ ...r, session_id: serviceRequestSession(r, sessions)?.session_id ?? null })),
    reservations: reservationsEnabled ? reservations : [],
    reservationBars,
    customerCalls: reservationsEnabled ? customerCalls : [],
    now,
  })
  const requestsById = new Map(serviceRequests.requests.map((r) => [r.id, r]))
  const customerCallsById = new Map(customerCalls.map((t) => [t.taskId, t]))
  const reminderIds = new Set(dueReminders.reservationIds)

  // Cột phải: thao tác bàn > chọn bàn cho đặt bàn > chi tiết đặt bàn > bảng Ghép bàn trống > bill > việc cần xử lý.
  const selectedReservation = selectedReservationId ? reservationsById.get(selectedReservationId) ?? null : null
  const hasBill = selected !== null || pickedSessions.length > 0
  const panel: 'tableAction' | 'pick' | 'reservation' | 'freeMerge' | 'bill' | 'work' =
    tableAction ? 'tableAction'
      : reservationPick && pickReservation ? 'pick'
      : selectedReservation ? 'reservation'
        : freeMerge && view === 'floor' ? 'freeMerge'
          : hasBill ? 'bill'
            : 'work'
  // Giờ khách đặt muộn hơn trong ngày của bàn (buildMoveTargets) — chỉ để nhắc trong hộp gọi món, không chặn.
  const walkInNotice = (() => {
    if (walkIn?.step !== 'menu' || !walkIn.fromGrid) return null
    const at = moveTargets.find((t) => t.id === walkIn.tableId)?.laterReservationAt
    return at ? `Bàn này có khách đặt lúc ${clock(new Date(at).getTime())}. Vẫn mở bàn được, nhớ báo khách.` : null
  })()

  // "Trực tuyến" chỉ khi: trình duyệt có mạng + kênh realtime đang nối + lần tải dữ liệu gần nhất không lỗi.
  // Trước đây chỉ đọc trạng thái kênh realtime — mất mạng kênh chưa kịp báo nên vẫn hiện xanh.
  const live = online && connected && error?.source !== 'reload'
  const offlineWatch = useOfflineWatch(live)
  const outageInfo = useMemo(
    () => (offlineWatch.outage ? { ...offlineWatch.outage, ...outageOrders(sessions, offlineWatch.outage) } : null),
    [offlineWatch.outage, sessions],
  )

  // Bàn hết hạn còn nợ: POS là lối thu DUY NHẤT nên luôn có chip ở mọi cách xem; không còn bàn nào thì chip tự ẩn.
  const expiredDebt = expiredDebtSummary(sessions)
  const chips: { key: string; label: string; count: number; tone: StatusTone; icon: ReactNode; filter: WorkFilter; debt?: boolean }[] = [
    { key: 'orders', label: 'Lượt món chờ duyệt', count: workItems.filter((i) => i.filter === 'orders').length, tone: 'success', icon: <BellRing />, filter: 'orders' },
    { key: 'calls', label: 'Gọi nhân viên', count: serviceRequests.requests.length, tone: 'info', icon: <Bell />, filter: 'calls' },
    ...(reservationsEnabled ? [
      { key: 'booking', label: 'Đặt bàn chờ duyệt', count: timeline.summary.pendingReservations, tone: 'warning' as const, icon: <CalendarDays />, filter: 'booking' as const },
      { key: 'late', label: 'Khách trễ / xung đột', count: timeline.summary.lateReservations + timeline.summary.conflicts, tone: 'critical' as const, icon: <TriangleAlert />, filter: 'booking' as const },
      { key: 'unassigned', label: 'Chưa xếp bàn', count: timeline.summary.unassignedReservations, tone: 'neutral' as const, icon: <CalendarClock />, filter: 'booking' as const },
    ] : []),
    ...(expiredDebt ? [{ key: 'debt', label: 'Chưa thu', count: expiredDebt.count, tone: 'critical' as const, icon: <ReceiptText />, filter: 'all' as const, debt: true }] : []),
  ]
  const workTotal = workItems.length
  // Kiểu chuông "Báo liên tục": hết việc chờ thì im ngay, không đợi người chạm màn hình.
  useEffect(() => { if (workTotal === 0) stopBell() }, [workTotal])

  // Ô chọn khu của Timeline / Danh sách: cùng danh sách + số đếm với lưới Sơ đồ (gridAreaCounts).
  const areaItems = gridAreaItems

  return (
    <div className="flex h-full min-h-0 flex-1 bg-slate-50" onClickCapture={unlockAllBells}>
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Thanh trên — bản Stitch P01: tên trang + quán, trực tuyến, ca, nút chính cam đặc */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-200 bg-white px-4 py-2.5 md:px-5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold text-slate-900">MEVO POS</h1>
                <span className="max-w-48 truncate rounded-md border border-orange-200 bg-orange-50 px-2 py-0.5 text-[13px] font-semibold text-orange-700">{storeName}</span>
                {/* Vai trò đang vận hành máy quầy, nhãn lấy từ ROLE_LABEL (chủ quán, thu ngân, quản lý có quyền khác nhau).
                    Chỉ hiện tên vai trò; email chỉ còn ở tooltip khi rê chuột (anh Tú 2026-11-17). */}
                <span
                  className="inline-flex max-w-64 items-center gap-1.5 truncate rounded-md border border-slate-300 bg-slate-900 px-2 py-0.5 text-[13px] font-semibold text-white"
                  title={operatorEmail ?? undefined}
                >
                  <UserRound className="size-3.5 shrink-0" aria-hidden />
                  {operatorRoleLabel ?? (canArrange ? 'Chủ quán' : 'Thu ngân')}
                </span>
              </div>
              <p className="hidden text-[13px] text-slate-500 sm:block">Điều hành bàn &amp; mâm gọi món</p>
            </div>
            <span
              role="status"
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[13px] font-medium',
                live ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-red-200 bg-red-50 text-red-700',
              )}
            >
              <span className={cn('size-2 rounded-full', live ? 'bg-emerald-500' : 'animate-pulse bg-red-500')} aria-hidden />
              {live ? 'Trực tuyến' : 'Mất kết nối — đang thử lại'}
            </span>
            {clockNow !== null && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[13px] font-medium text-slate-700 tabular">
                <CalendarDays className="size-3.5 text-slate-400" aria-hidden />
                {new Date(now).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' })}
                {/* Quán không đặt giờ phục vụ thì chỉ hiện ngày: thêm chữ là cụm nút bên phải rớt dòng ở màn 1920 (2026-12-28). */}
                {servingHours.length > 0 && (
                  <span className="font-semibold text-orange-600">{`Ca ${servingHours.map((p) => `${p.open}–${p.close}`).join(', ')}`}</span>
                )}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <IconButton icon={<Volume2 />} label="Âm lượng chuông" aria-expanded={volumeOpen} onClick={() => setVolumeOpen((v) => !v)} />
              {volumeOpen && (
                <div className="absolute right-0 top-full z-40 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-3 shadow-modal">
                  <p className="mb-2 text-sm font-semibold text-slate-900">Âm lượng chuông trên máy này</p>
                  <BellVolumeControl />
                  <div className="mt-2 flex justify-end"><Button type="button" variant="ghost" onClick={() => setVolumeOpen(false)}>Đóng</Button></div>
                </div>
              )}
            </div>
            <PosLockButton />
            <ShiftControls
              state={cashShift.state}
              reload={cashShift.reload}
              openTablesCount={openSessions.reduce((n, s) => n + s.tables.length, 0)}
              storeId={storeId}
              request={shiftRequest}
            />
            {reservationsEnabled && !arrange && !pickingTable && !freeMerge && (
              <Button variant="primary" icon={<CalendarPlus />} onClick={() => {
                setBookingError(null)
                setNewBooking({ table: null, arrivalAt: roundedArrival() })
              }}>
                Đặt bàn
              </Button>
            )}
            {!arrange && !pickingTable && !mergeMode && !freeMerge && (
              <Button icon={<UserPlus />} onClick={() => setWalkIn({ step: 'pick' })} disabled={busy} className="border-orange-600 font-semibold text-orange-700 hover:bg-orange-50">
                Khách lẻ
              </Button>
            )}
            {/* Timeline: nút Gộp bill nằm ở hàng "Về Bây giờ" (anh Tú 2026-10-09); sơ đồ / danh sách giữ ở đây. */}
            {view !== null && view !== 'timeline' && mergeButton}
            {freeMergeButton}
            {/* Sắp xếp bàn ở thanh trên (không ở hàng lọc): màn quầy 1920 có cột phải thì hàng lọc xuống dòng, ăn chiều cao lưới. */}
            {view === 'floor' && !arrange && canArrange && arrangeButton}
            <Button icon={<ListTodo />} onClick={() => openWork()} className="xl:hidden">
              Việc cần xử lý{workTotal > 0 ? ` · ${workTotal}` : ''}
            </Button>
          </div>
        </div>

        <OfflineBanner downSince={offlineWatch.downSince} outage={outageInfo} onDismiss={offlineWatch.dismiss} onShowOrders={() => openWork('orders')} />
        <PrintStatusBanner
          status={printStatus.status}
          busyJobIds={busyPrintJobs}
          dismissingAll={dismissingAllPrint}
          onRetry={(j) => void runPrintJobAction(j.id, retryPrintJob)}
          onBrowserPrint={(j) => void runPrintJobAction(j.id, markPrintedInBrowser)}
          onDismiss={(j) => void runPrintJobAction(j.id, markPrintedInBrowser)}
          onDismissAll={(jobs) => void onDismissAllPrintJobs(jobs)}
        />
        <ShiftStaleBanner
          state={cashShift.state}
          busy={shiftContinueBusy}
          onCloseOld={() => setShiftRequest({ kind: 'close', n: Date.now() })}
          onContinue={() => void onContinueShift()}
        />

        {actionView && (
          <div role="status" className="max-xl:hidden flex flex-wrap items-center justify-between gap-2 border-b border-primary/30 bg-primary-light px-4 py-2 md:px-5">
            <p className="text-sm font-medium text-primary">{actionView.sourceGone ? actionView.title : actionView.hint}</p>
            <Button disabled={busy} onClick={endTableAction} className="min-h-9 md:min-h-9">Huỷ</Button>
          </div>
        )}

        {freeMerge && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/30 bg-primary-light px-4 py-2 md:px-5">
            <p className="text-sm font-medium text-primary">
              Đang ghép bàn trống: bấm các bàn trống để chọn · <span className="tabular">đã chọn {effectivePicked.size}</span>
            </p>
          </div>
        )}

        {mergeMode && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/30 bg-primary-light px-4 py-2 md:px-5">
            <p className="text-sm font-medium text-primary">
              Gộp bill: bấm từng thanh / ô bàn để chọn mâm · <span className="tabular">đã chọn {pickedSessionIds.size}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="ghost"
                onClick={() => setPickedSessionIds((prev) => prev.size === openSessions.length ? new Set() : new Set(openSessions.map((s) => s.session_id)))}
              >
                {pickedSessionIds.size === openSessions.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
              </Button>
              <Button onClick={dongBill}>Thoát gộp bill</Button>
            </div>
          </div>
        )}

        {/* Hàng đợi — dải tối như Stitch P01: chip viền màu + số tô đặc. Bấm chip mở Việc cần xử lý đúng bộ lọc. */}
        <div className="flex items-center gap-2 overflow-x-auto bg-slate-900 px-4 py-2 [scrollbar-width:none] md:px-5 [&::-webkit-scrollbar]:hidden">
          <span className="flex shrink-0 items-center gap-1 text-[13px] font-bold tracking-wide text-amber-400 uppercase max-xl:-order-2">
            <Zap className="size-3.5" aria-hidden />Hàng đợi:
          </span>
          {chips.map((c) => {
            const active = c.count > 0
            const dark = QUEUE_CHIP[c.tone]
            return (
              <button
                key={c.key}
                type="button"
                onClick={() => { openWork(c.filter); if (c.debt) setDebtOpen(true) }}
                className={cn(
                  'inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold whitespace-nowrap transition-colors [&>svg]:size-3.5',
                  active ? dark.chip : 'border-slate-700 text-slate-400 hover:text-slate-200',
                  // Dưới xl cột phải bị gập: chip nợ là dấu duy nhất, phải đứng đầu chứ không khuất sau mép cuộn.
                  c.debt && 'max-xl:-order-1',
                )}
              >
                {c.icon}
                {c.label}
                <span className={cn('rounded-full px-1.5 text-[12px] leading-5 font-bold tabular', active ? dark.count : 'bg-slate-800 text-slate-400')}>{c.count}</span>
              </button>
            )
          })}
        </div>

        {error && (
          <div className="px-4 pt-3 md:px-5">
            {error.source === 'reload' ? (
              <Banner tone="error" title="Không tải được dữ liệu mới nhất" action={<Button onClick={() => void reload()} className="min-h-9 md:min-h-9">Thử lại</Button>}>
                {error.message}
              </Banner>
            ) : (
              <Banner tone="warning" title={error.message} onClose={() => setError(null)} />
            )}
          </div>
        )}

        {paymentTiming === 'prepay' && (
          <div className="px-4 pt-3 md:px-5">
            <Banner tone="info" title="Quán đang chạy trả trước">
              Phiên bàn chỉ dùng ở chế độ trả sau. Vẫn sắp xếp được vị trí bàn cho sau này.
            </Banner>
          </div>
        )}

        {/* Đổi cách xem + lọc khu vực + chú giải — bản Stitch P01. Chưa hydrate (view null) → khung chờ, không nháy Timeline. */}
        {/* Màn nhỏ đang thao tác bàn: ẩn hàng này để nhường chỗ cho các bàn (bảng dưới đáy đã chiếm gần nửa màn). */}
        <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-200 bg-white px-4 py-2 md:px-5', tableAction && 'max-xl:hidden')}>
          {view === null ? (
            <Skeleton className="h-11 w-72" />
          ) : (
            <>
              <div className="flex items-center gap-1">
                <div role="tablist" aria-label="Cách xem" className="inline-flex rounded-lg bg-slate-100 p-1">
                  {(['timeline', 'floor', 'list'] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={view === value}
                      onClick={() => switchView(value)}
                      className={cn(
                        'min-h-9 cursor-pointer rounded-md px-4 text-sm font-semibold transition-colors',
                        view === value ? 'bg-orange-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900',
                      )}
                    >
                      {POS_VIEW_LABEL[value]}
                    </button>
                  ))}
                </div>
                {defaultView && <DefaultViewPin view={view} defaultView={defaultView} onPin={pinView} />}
              </div>
              {/* Bố cục A (spec 2026-11-17 §5.2): ở Sơ đồ, chọn khu + lọc trạng thái + tìm + Sắp xếp bàn chung dòng với tab. */}
              {view === 'floor' && !arrange && (
                <>
                <FloorGridFilters
                  areaItems={gridAreaItems}
                  areaFilter={gridAreaFilter}
                  onArea={setGridArea}
                  counts={gridCounts}
                  status={gridStatus}
                  onStatus={setGridStatus}
                  query={gridQuery}
                  onQuery={setGridQuery}
                />
                <FloorZoomControls zoom={floorZoom} onZoom={changeFloorZoom} />
                </>
              )}
              {view !== 'floor' && areaItems.length > 1 && (
                <label className="flex items-center gap-2 text-[13px] font-medium text-slate-500">
                  <span className="sr-only">Khu vực</span>
                  <select
                    value={areaFilter}
                    onChange={(e) => setAreaFilter(e.target.value)}
                    className="min-h-9 cursor-pointer rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800 focus:border-orange-500 focus:ring-2 focus:ring-orange-200 focus:outline-none"
                  >
                    {areaItems.map((a) => (
                      <option key={a.value} value={a.value}>{a.value === ALL_AREAS ? `Tất cả khu vực (${a.count} bàn)` : `${a.label} (${a.count} bàn)`}</option>
                    ))}
                  </select>
                </label>
              )}
              {view !== 'floor' && <TableStateLegend className="ml-auto hidden 2xl:flex" />}
              {/* Đang sắp xếp: Hủy / Lưu sơ đồ ở hàng tab như cũ. Ngoài lúc sắp xếp, nút Sắp xếp bàn nằm ở thanh trên. */}
              {view === 'floor' && arrange && canArrange && (
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  <Button disabled={floor.saving} onClick={floor.cancel}>Hủy chỉnh sửa</Button>
                  {arrangeButton}
                </div>
              )}
            </>
          )}
        </div>

        {/* Vùng chính */}
        <div className="flex min-h-0 flex-1 flex-col">
          {(view === null || (clockNow === null && !arrange)) && <div className="px-4 md:px-5"><SkeletonList rows={6} label="Đang tải POS" /></div>}
          {clockNow !== null && view === 'timeline' && (
            <TimelineView
              tables={filteredTables}
              areas={floor.draft.areas}
              rows={timeline.rows}
              unassigned={areaFilter === ALL_AREAS ? timeline.unassigned : []}
              window={timeWindow}
              now={now}
              sessionsById={sessionsById}
              reservationsById={reservationsById}
              trayColors={trayColors}
              selectedSessionId={selectedSessionId}
              pickedSessionIds={pickedSessionIds}
              selectedReservationId={selectedReservationId}
              onSelectSession={selectSession}
              onSelectReservation={selectReservation}
              toolbarExtra={mergeButton}
              openableTableIds={freeTableIds}
              onOpenTable={!mergeMode && !arrange && !pickingTable && !busy ? (tableId) => {
                // "+ Mở bàn" = Khách lẻ đã chọn sẵn bàn: vào thẳng bước chọn món (bàn chỉ mở khi gửi món, mig 099).
                const table = freeTables.find((t) => t.id === tableId)
                if (!table) return
                setWalkIn({ step: 'menu', tableId: table.id, tableNumber: table.table_number })
              } : undefined}
            />
          )}
          {clockNow !== null && view === 'list' && (
            <ListView
              sessions={sessions}
              reservationBars={[...reservationBars.values()]}
              reservationsById={reservationsById}
              tableNames={tableNames}
              trayColors={trayColors}
              visibleTableIds={visibleTableIds}
              selectedSessionId={selectedSessionId}
              pickedSessionIds={pickedSessionIds}
              selectedReservationId={selectedReservationId}
              onSelectSession={selectSession}
              onSelectReservation={selectReservation}
            />
          )}
          {view === 'floor' && arrange && (
            <FloorArrange floor={floor} occupied={stateByTable} />
          )}
          {clockNow !== null && view === 'floor' && !arrange && (
            // Dưới xl bảng Ghép bàn trống / thao tác bàn là sheet đáy không chặn (cao tối đa 45dvh): chừa đáy để cuộn tới hàng ô cuối.
            <div className={cn('min-h-0 flex-1 overflow-auto px-4 py-3 md:px-5', (panel === 'freeMerge' || panel === 'tableAction') && 'pb-[45dvh] xl:pb-3')}>
              <div data-floor-zoom={floorZoom} style={{ zoom: floorZoom / 100 }} className="transition-[zoom] duration-200 ease-out motion-reduce:transition-none">
              <FloorGrid
                groups={gridGroups}
                lanes={!onCanvas && keepsPlaces}
                canvasLines={onCanvas && keepsPlaces && gridAreaFilter === ALL_AREAS ? floor.draft.lines : null}
                tile={(tableId) => gridTileView(tableId, { ...gridCtx, trays: trayColors, callingSessionIds, now })}
                trayColor={(tableId) => stateByTable.get(tableId)?.tray}
                selectedSessionId={selectedSessionId}
                pickedSessionIds={pickedSessionIds}
                pickedTableIds={effectivePicked}
                sessionIdOf={(tableId) => stateByTable.get(tableId)?.session.session_id ?? null}
                reservationMode={reservationPick !== null}
                selectMode={freeMerge}
                reservationTableIds={reservationPick?.tableIds ?? new Set()}
                // Chọn bàn cho đặt bàn: bàn có khách / đã giữ cho booking khác thì khoá.
                // Ngoài chế độ đó không khoá ô nào: bàn đang giữ cho khách đặt bấm vào mở chi tiết đặt bàn (§5.4).
                disabledReason={(tableId) => reservationPick
                  ? stateByTable.has(tableId)
                    ? 'Bàn đang có khách'
                    : reservationBlockedTableIds.has(tableId) ? 'Đã giữ cho booking khác' : null
                  : freeMerge && (stateByTable.has(tableId) || heldByTable.has(tableId)) ? 'Không ghép được: bàn có khách / đang giữ' : null}
                pickOf={actionView ? (tableId) => {
                  if (actionView.targetTableIds.has(tableId)) return { state: 'chosen', label: actionView.tag }
                  // Hai khách đặt khác giờ có thể chung một bàn: bàn đó vừa là bàn nguồn vừa bấm được.
                  if (actionView.sourceTableIds.has(tableId)) return { state: actionView.options.has(tableId) ? 'ok' : 'from', label: 'Đang chọn' }
                  return { state: actionView.options.has(tableId) ? 'ok' : 'off' }
                } : undefined}
                onTile={onGridTile}
              />
              </div>
            </div>
          )}
        </div>

        {/* Chân — số liệu có chấm màu như Stitch P01 */}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-slate-200 bg-white px-4 py-2.5 md:px-5">
          <ul className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-slate-500 tabular">
            <li><b className="text-base font-bold text-slate-900">{placed.length}</b> tổng bàn</li>
            <li className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-emerald-500" aria-hidden /><b className="font-bold text-emerald-700">{servingCount} bàn đang ăn</b>{placed.length > 0 ? ` (${Math.round((servingCount / placed.length) * 100)}% lấp đầy)` : ''}</li>
            <li className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-orange-500" aria-hidden /><b className="font-bold text-orange-700">{bookedSoon} đã đặt trong ca</b></li>
            <li className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-slate-400" aria-hidden /><b className="font-bold text-slate-700">{freeTables.length} bàn trống</b></li>
          </ul>
          <TableStateLegend className="2xl:hidden" />
        </div>
      </div>

      {workOpen && (
        <button type="button" aria-label="Đóng việc cần xử lý" onClick={() => setWorkOpen(false)} className="fixed inset-0 z-30 cursor-default bg-foreground/30 xl:hidden" />
      )}
      {/* Cột phải. Việc cần xử lý LUÔN mount (ẩn bằng class) để watcher gọi NV + chuông không bị tắt. */}
      <aside
        aria-label="Việc cần xử lý"
        className={cn(
          'flex-col bg-surface',
          // Chưa hydrate (view null) thì chưa biết có phải Sơ đồ không → ẩn hẳn (vẫn mount), không chớp cột ở xl.
          view === null ? 'hidden' : [
              // Màn hẹp: sheet phủ khi bấm chip/nút; từ xl: cột cố định khi không mở bill.
              workOpen ? 'fixed inset-y-0 right-0 z-40 flex w-full max-w-md shadow-modal xl:static xl:inset-auto xl:z-auto xl:max-w-none xl:shadow-none' : 'hidden',
              panel === 'work' ? 'xl:flex' : 'xl:hidden',
              'xl:w-[400px] xl:shrink-0 xl:border-l xl:border-border',
            ],
        )}
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b-2 border-orange-600 bg-white py-2.5 pr-2 pl-4">
          <h2 className="flex items-center gap-2 text-base font-bold text-orange-700">
            <ListTodo className="size-5" aria-hidden />Hàng đợi việc cần xử lý
            {workTotal > 0 && <span className="grid min-w-6 place-items-center rounded-full bg-red-600 px-1.5 text-[12px] leading-6 font-bold text-white tabular">{workTotal}</span>}
          </h2>
          <IconButton icon={<X />} label="Đóng" onClick={() => setWorkOpen(false)} className="xl:hidden" />
        </header>
        <ExpiredSessions sessions={sessions} selectedSessionId={selectedSessionId} open={debtOpen} onToggle={() => setDebtOpen((v) => !v)} onOpen={(id) => selectSession(id, false)} />
        <WorkQueue
          items={workItems}
          filter={workFilter}
          onFilter={setWorkFilter}
          now={now}
          reservationsEnabled={reservationsEnabled}
          sessionsById={sessionsById}
          requestsById={requestsById}
          reservationsById={reservationsById}
          customerCallsById={customerCallsById}
          trayColors={trayColors}
          reminderIds={reminderIds}
          preorderCounts={new Map(preorders.filter((p) => p.orderStatus !== 'cancelled').map((p) => [p.reservationId, p.currentSnapshot.items.length]))}
          busy={busy || reminderBusy || customerCallBusy}
          requestBusyId={serviceRequests.busyId}
          requestError={serviceRequests.error}
          footer={reservationsEnabled ? (
            <div className="-mx-4 mt-1">
              <ReservationPreorderPanel
                rows={preorders}
                busy={busy}
                onRelease={onReleasePreorder}
                onPrint={onPrintPreorder}
                onResolveWaste={onResolvePreorderWaste}
              />
            </div>
          ) : null}
          handlers={{
            onOpenSession: openQueueSession,
            onOpenReservation: selectReservation,
            onConfirmOrder: (id) => void onConfirmOrder(id),
            onRejectOrder: setRejectingOrderId,
            onDecideVoid: (id, approve, print) => void onDecideVoid(id, approve, print),
            onResolveRequest: (id) => void resolveRequest(id),
            onConfirmReservation: beginReservationConfirm,
            onArriveReservation: (r) => void arriveReservationFromPos(r),
            onSnoozeReservation: (id, minutes) => void snoozeReminders([id], minutes),
            onPickReservationFood: canPickFood ? openReservationFood : undefined,
            onResolveCustomerCall: (id, outcome) => void resolveCustomerCall(id, outcome),
          }}
        />
      </aside>

      {panel === 'tableAction' && tableAction && actionView && (
        <TableActionPanel
          action={tableAction}
          view={actionView}
          busy={busy}
          error={tableActionError}
          onChange={(next) => { setTableActionError(null); setTableAction(next) }}
          onConfirm={() => void confirmTableAction()}
          onCancel={() => { if (!sendingTableActionRef.current) endTableAction() }}
        />
      )}
      {panel === 'pick' && pickReservation && reservationPick && (
        <ReservationPickPanel
          reservation={pickReservation}
          tableCount={reservationPick.tableIds.size}
          busy={busy}
          onCancel={cancelReservationPick}
          onConfirm={() => void confirmReservationFromPos()}
        />
      )}
      {panel === 'reservation' && selectedReservation && (
        <ReservationDetail
          key={selectedReservation.reservationId}
          reservation={selectedReservation}
          bar={reservationBars.get(selectedReservation.reservationId)}
          preorder={activePreorder(preorders, selectedReservation.reservationId)}
          onPickFood={canPickFood ? openReservationFood : undefined}
          busy={busy || reminderBusy}
          canSnooze={new Date(selectedReservation.arrivalAt).getTime() <= now}
          onClose={() => setSelectedReservationId(null)}
          onConfirm={beginReservationConfirm}
          onArrive={(r) => void arriveReservationFromPos(r)}
          onSnooze={(id, minutes) => void snoozeReminders([id], minutes)}
          onNoShow={noShowReservation}
          onCancel={(r, reason) => void reservationAction(() => cancelStoreReservation(r.reservationId, reason))}
          onPrintPreorder={(row, reason) => onPrintPreorder(row, 'original', reason)}
          tableActionBlocked={{
            resMove: actionBlocked('resMove', selectedReservation.reservationId, tableActionData),
            resSwap: actionBlocked('resSwap', selectedReservation.reservationId, tableActionData),
          }}
          // Khách đang xin điều chỉnh vẫn hiện mục Đổi chỗ (khoá, kèm lý do); khách hẹn ngày khác thì không.
          onTableAction={reservationCanMove({ ...selectedReservation, status: selectedReservation.status === 'change_requested' ? 'confirmed' : selectedReservation.status }, now) ? beginTableAction : undefined}
          walkInTables={walkInTableIds(selectedReservation, gridCtx).flatMap((id) => freeTables.filter((t) => t.id === id).map((t) => ({ id, number: t.table_number })))}
          onWalkIn={orderFreeTable}
        />
      )}
      {panel === 'freeMerge' && (
        <FreeMergePanel
          tables={freeTables.filter((t) => effectivePicked.has(t.id))}
          busy={busy}
          onCreate={() => void chay(async () => {
            const res = await createTraySession([...effectivePicked])
            if (res.ok) exitFreeMerge()
            return res
          })}
          onExit={exitFreeMerge}
        />
      )}
      {panel === 'bill' && (
        <PosBillPanel
          now={now}
          bankAccount={bankAccount}
          loadBankAccount={async () => {
            const r = await readStoreBankAccount(supabase, storeId)
            return r.ok ? r.bank : null
          }}
          loadDebtCustomers={() => readDebtCustomers(supabase, storeId)}
          // Đổi bàn / gộp bill khác = bill mới: về tab Hoá đơn, thoát màn thanh toán đang dở. Khoá ghi rõ từng nhánh.
          key={selected ? `bill:${selected.session_id}` : `merge:${[...pickedSessionIds].sort().join(',')}`}
          trayColors={trayColors}
          preorders={preorders}
          onPrintPreorder={(row, reason) => onPrintPreorder(row, 'original', reason)}
          selected={selected}
          picked={pickedSessions}
          busy={busy}
          onPay={(list, payment) => void onPay(list, payment)}
          onPrint={onPrint}
          onConfirmOrder={(id) => void onConfirmOrder(id)}
          onRejectOrder={setRejectingOrderId}
          onPrintOrder={onPrintOrder}
          onOpenManualOrder={(sessionId) => setManualOrder({ sessionId, tableNumber: sessionsById.get(sessionId)?.table_number ?? '' })}
          onVoidOrderItem={onVoidOrderItem}
          onSetItemQuantity={onSetItemQuantity}
          onRestoreOrderItem={(itemId) => void onRestoreOrderItem(itemId)}
          onReset={onReset}
          tableActionBlocked={{
            move: shownSession && actionBlocked('move', shownSession.session_id, tableActionData),
            add: shownSession && actionBlocked('add', shownSession.session_id, tableActionData),
            join: shownSession && actionBlocked('join', shownSession.session_id, tableActionData),
          }}
          onTableAction={beginTableAction}
          onSetDiscount={onSetDiscount}
          onReleaseHost={(sid) => void chay(() => releaseTableSessionHost(sid))}
          onEditInfo={setInfoSession}
          onClearPick={() => {
            setPickedSessionIds(new Set())
            setPickedTableIds(new Set())
          }}
          onDismiss={dongBill}
        />
      )}
      {infoSession && (
        <SessionInfoDialog
          session={infoSession}
          onClose={() => setInfoSession(null)}
          onSaved={() => { setInfoSession(null); void reloadAfterItems() }}
        />
      )}
      {pendingConfirm && (
        <ConfirmDialog
          open
          title={pendingConfirm.title}
          description={pendingConfirm.description}
          confirmLabel={pendingConfirm.confirmLabel}
          tone={pendingConfirm.tone}
          busy={busy}
          onCancel={() => { if (!busy) setPendingConfirm(null) }}
          onConfirm={() => {
            if (confirmFiredRef.current) return
            confirmFiredRef.current = true
            void pendingConfirm.run().finally(() => setPendingConfirm(null))
          }}
        />
      )}
      {manualOrder && (
        <ManualOrderSheet
          key={manualOrder.sessionId}
          tableNumber={manualOrder.tableNumber}
          categories={categories}
          busy={busy}
          onClose={() => setManualOrder(null)}
          onCloseUnsure={onCloseUnsureItems}
          onSubmit={(items, requestId, print) => onAddManualItems(manualOrder.sessionId, items, requestId, print)}
        />
      )}
      {foodPick && (
        <ManualOrderSheet
          key={`food:${foodPick.reservation.reservationId}`}
          tableNumber={foodPick.reservation.tableNumbers.join(', ') || 'Chưa xếp bàn'}
          title={`Chọn món · ${foodPick.reservation.customerName} · ${foodPick.reservation.tableNumbers.join(', ') || 'Chưa xếp bàn'}`}
          categories={categories}
          busy={false}
          onClose={() => setFoodPick(null)}
          preorder={{
            initialLines: snapshotToDraft(foodPick.preorder?.currentSnapshot.items ?? [], categories),
            initialNote: foodPick.preorder?.currentSnapshot.note ?? '',
            onSave: async (items, note, requestId, print) => {
              const result = await savePreorder(foodPick.reservation.reservationId, items, note, foodPick.preorder?.revision ?? 0, requestId)
              if (!result.ok) return result
              if (print) void printSavedPreorder(foodPick.reservation.reservationId)
              else await reloadPreorders()
              return result
            },
            onClear: async (requestId) => {
              if (!foodPick.preorder) return { ok: true }
              const result = await cancelPreorder(foodPick.preorder.orderId, foodPick.preorder.revision, requestId)
              if (result.ok) await reloadPreorders()
              return result
            },
          }}
        />
      )}
      {walkIn?.step === 'pick' && (
        <WalkInPicker
          tables={freeTables}
          areas={floor.draft.areas.map((a) => ({ id: a.id, name: a.name, color: a.color ?? null }))}
          onClose={() => setWalkIn(null)}
          onPick={(t) => setWalkIn({ step: 'menu', tableId: t.id, tableNumber: t.table_number })}
        />
      )}
      {walkIn?.step === 'menu' && (
        <ManualOrderSheet
          key={walkIn.tableId}
          tableNumber={walkIn.tableNumber}
          title={walkIn.fromGrid ? `${walkIn.tableNumber} · Gọi món` : `Khách lẻ · ${walkIn.tableNumber}`}
          notice={walkInNotice}
          categories={categories}
          busy={busy}
          onClose={() => setWalkIn(null)}
          onCloseUnsure={onCloseUnsureItems}
          onSubmit={(items, requestId, print) => onWalkIn(walkIn.tableId, items, requestId, print)}
        />
      )}
      {newBooking && (
        <NewReservationSheet
          table={newBooking.table}
          arrivalAt={newBooking.arrivalAt}
          floor={floor.draft}
          sessions={sessions}
          reservations={reservations}
          planningHoldMinutes={planningHoldMinutes}
          busy={bookingBusy}
          error={bookingError}
          onClose={() => setNewBooking(null)}
          onSubmit={(values) => void submitNewBooking(values)}
        />
      )}
      {rejectingOrderId && (
        <RejectOrderSheet
          orderId={rejectingOrderId}
          busy={busy}
          onClose={() => setRejectingOrderId(null)}
          onConfirm={(reason, note) => onRejectOrder(rejectingOrderId, reason, note)}
        />
      )}
    </div>
  )
}

function ReservationPickPanel({ reservation, tableCount, busy, onCancel, onConfirm }: {
  reservation: ReservationRow
  tableCount: number
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <aside
      aria-label="Xác nhận đặt bàn"
      className="fixed inset-x-0 bottom-0 z-40 flex flex-col gap-3 border-t border-info-border bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-modal xl:static xl:w-[400px] xl:shrink-0 xl:overflow-y-auto xl:border-t-0 xl:border-l xl:border-l-border xl:shadow-none"
    >
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
          <CalendarDays className="size-5 text-info" aria-hidden />
          Xác nhận đặt bàn
        </h2>
        <p className="mt-1 text-sm font-medium text-foreground">{reservation.customerName} · {reservation.partySize} khách</p>
        <p className="mt-1 text-[13px] text-muted">Chọn bàn trực tiếp trên sơ đồ. Bill đang mở được giữ nguyên và không thể thao tác trong lúc này.</p>
      </div>
      <p className="rounded-lg bg-info-bg px-3 py-2 text-sm font-medium text-info tabular">Đã chọn {tableCount} bàn</p>
      <div className="grid grid-cols-2 gap-2">
        <Button size="touch" disabled={busy} onClick={onCancel}>Hủy</Button>
        <Button variant="primary" size="touch" isLoading={busy} disabled={tableCount === 0} onClick={onConfirm}>Xác nhận bàn</Button>
      </div>
    </aside>
  )
}
