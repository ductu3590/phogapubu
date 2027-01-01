'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft, Banknote, BellRing, Clock3, Layers, Link2, Lock, Minus, Pencil, Plus, Printer, Receipt,
  Smartphone, UserRound, X,
} from 'lucide-react'
import type { OpenTableSession, SessionOrderItem, SessionOrderRow } from '@/lib/actions/table-session'
import type { ReservationPreorderRow } from '@/lib/actions/reservation-preorders'
import { sessionTimeoutMessage } from '@/lib/session-timeout'
import { cashChange, parseVnd } from '@/lib/cash-change'
import { cashGivenError, debtRestBoxes, fillOtherSide, payButtonLabel, paymentDraft, type PayMethod, type PaymentLine } from '@/lib/collect-payment'
import { debtChoiceError, type DebtCustomerChoice, type DebtCustomerSummary } from '@/lib/debts'
import { billTotals, combinedDiscount, sessionDiscountOf, type BillDiscount } from '@/lib/bill-discount'
import { isReviewableOrder, orderRound } from '@/lib/pos-work-queue'
import { clock } from '@/lib/pos-timeline'
import { callerName, orderCallerLabel } from '@/lib/order-caller'
import { staleOrderLabel } from '@/lib/pos-offline-watch'
import { guestLabel, sessionGuest } from '@/lib/session-guest'
import { sessionNote } from '@/lib/session-info'
import { tableVisualState } from '@/lib/table-status'
import type { TrayAssignment } from '@/lib/tray-colors'
import { Button, IconButton } from '@/components/ui/button'
import { Banner, EmptyState } from '@/components/ui/feedback'
import { Input, Select } from '@/components/ui/field'
import { Dialog } from '@/components/ui/dialog'
import { STATUS_TONE_CLASSES, TABLE_STATE, type TableVisualState } from '@/components/ui/status'
import { cn } from '@/lib/utils'
import { filterBillLines, groupBillLines, lineAmount, type BillLot } from '@/lib/bill-lines'
import { pendingVoidCount } from '@/lib/void-request'
import { billHistory, rejectReasonLabel, tableCalls, type BillEditResult, type CallDecision } from '@/lib/pos-bill-history'
import type { MoveTarget } from '@/lib/table-move'
import { groupTablesByArea, type StaffArea } from '@/lib/staff-area-groups'
import DiscountDialog from './discount-dialog'
import VoidReasonDialog from './void-reason-dialog'
import { useBillEdit } from './use-bill-edit'
import BillLines, { BillSearch } from './bill-lines'
import { buildBillQr, paymentQrAmount } from '@/lib/bill-qr'
import type { BankAccountFields } from '@/lib/vietqr'
import PaymentMethodFields from './payment-method-fields'
import DebtCustomerPicker from './debt-customer-picker'

// Bill của /admin/pos theo bản Stitch P01 (bill dạng tab) + P03 (lượt gọi mới) + P04 (thanh toán một nút).
// Mọi con số tiền là của server (OpenTableSession.total, order.total_amount); bill KHÔNG tự cộng tổng.
// Thành tiền từng dòng món chỉ để đọc (đơn giá snapshot × số lượng). Thu tiền (mig 112a): gửi từng khoản +
// tiền khách đưa lên collect_table_bill; server tự tính số phải thu và từ chối nếu lệch.

/**
 * Một lần bấm "Đã nhận" ở màn Thanh toán → tham số của collectTableBill (trừ sessionIds).
 * debtCustomer (mig 123): khách nợ khi có phần ghi nợ, không thì null — đổi sang tham số RPC bằng buildCollectPayload.
 */
export type PosPayment = { lines: PaymentLine[]; cashGiven: number | null; clientRequestId: string; debtCustomer: DebtCustomerChoice | null; printBill: boolean }

/** Đọc danh sách khách nợ (readDebtCustomers, đọc từ trình duyệt — không poll bằng server action). */
export type LoadDebtCustomers = () => Promise<{ ok: true; customers: DebtCustomerSummary[] } | { ok: false; error: string }>

const dong = (n: number) => n.toLocaleString('vi-VN') + 'đ'
const gio = (iso: string) => clock(new Date(iso).getTime())

type Tab = 'bill' | 'new' | 'prints'

// Nhãn ngắn trên đầu bill — nhãn dài đè mất tên mâm.
const BILL_STATE: Record<TableVisualState, string> = {
  serving: 'Phục vụ',
  booked: 'Đã đặt',
  pending: 'Chờ duyệt',
  late: 'Quá hạn',
  free: 'Chưa gọi',
}

export type PosBillPanelProps = {
  /** Tài khoản nhận tiền của quán (VietQR); không truyền = không hiện QR. */
  bankAccount?: BankAccountFields | null
  /** Đọc lại tài khoản nhận tiền mới nhất lúc mở màn Thanh toán (máy khác có thể vừa đổi); lỗi thì dùng bankAccount của trang. */
  loadBankAccount?: () => Promise<BankAccountFields | null>
  /** Mig 123: danh sách khách nợ cho lựa chọn "Ghi nợ"; tải MỘT lần khi chọn Ghi nợ / bật Ghi nợ phần còn lại. */
  loadDebtCustomers: LoadDebtCustomers
  selected: OpenTableSession | null
  picked: OpenTableSession[]
  freeTables: { id: string; table_number: string }[]
  otherSessions: OpenTableSession[]
  trayColors: Map<string, TrayAssignment>
  busy: boolean
  onPay: (list: OpenTableSession[], payment: PosPayment) => void
  onPrint: (list: OpenTableSession[]) => void
  onReset: (s: OpenTableSession) => void
  onAddTable: (sessionId: string, tableId: string) => void
  /** Bàn trống chuyển được tới (đã loại bàn trong khung giữ đặt trước) + khu để nhóm danh sách. */
  moveTargets: MoveTarget[]
  moveAreas: StaffArea[]
  onMoveTable: (sessionId: string, fromTableId: string, toTableId: string) => void
  /** Chuyển CẢ mâm (mọi bàn của phiên) sang một bàn trống (mig 106). */
  onMoveTray: (sessionId: string, toTableId: string) => void
  onMergeInto: (sessionId: string, targetSessionId: string) => void
  onReleaseHost: (sessionId: string) => void
  /** Mở hộp sửa tên khách + ghi chú (mig 159). Hộp do trang giữ để bill đóng giữa chừng không mất chữ đang gõ. */
  onEditInfo: (s: OpenTableSession) => void
  onConfirmOrder: (orderId: string) => void
  onRejectOrder: (orderId: string) => void
  onPrintOrder: (orderId: string) => void
  onOpenManualOrder: (sessionId: string) => void
  /** Lỗi trả về để hộp lý do tự hiện; không đẩy lên banner của trang. print = in phiếu huỷ sau khi bỏ. */
  onVoidOrderItem: (orderItemId: string, type: 'cancelled' | 'gift', reason: string, print: boolean) => Promise<BillEditResult>
  /** Mig 098: sửa số lượng có lý do. Lỗi trả về để hộp tự hiện, như onVoidOrderItem. */
  onSetItemQuantity: (orderItemId: string, quantity: number, reason: string, print: boolean) => Promise<BillEditResult>
  onRestoreOrderItem: (orderItemId: string) => void
  /** Giảm giá cả bill (mig 107). 1 phiên → RPC một phiên, gộp bill → RPC nhiều phiên. null = bỏ giảm giá. Lỗi trả về để hộp tự hiện. */
  onSetDiscount: (sessionIds: string[], d: BillDiscount) => Promise<BillEditResult>
  onClearPick: () => void
  onDismiss: () => void
  /** Hàng chờ món đặt trước — để in phiếu món đặt trước ngay trong bill khi khách đã đến. */
  preorders: ReservationPreorderRow[]
  onPrintPreorder: (row: ReservationPreorderRow, reason?: string) => Promise<{ ok: boolean }>
  /** Giờ hiện tại (ms) — để gắn nhãn "đã chờ N phút" cho lượt món chờ duyệt lâu. */
  now: number
}

/** Ai gọi lượt này — tab Lịch sử. */
function sourceTag(order: SessionOrderRow): { label: string; className: string } {
  if (order.order_source === 'pos') return { label: 'POS', className: 'bg-slate-700' }
  if (order.order_source === 'staff') return { label: 'NV', className: 'bg-blue-600' }
  if (order.order_source === 'reservation_preorder') return { label: 'Đặt trước', className: 'bg-purple-600' }
  return { label: 'QR', className: 'bg-orange-600' }
}

function orderLabel(session: OpenTableSession, order: SessionOrderRow): string {
  if (order.order_source === 'pos') return 'Ghi tay'
  if (order.order_source === 'reservation_preorder') return 'Món đặt trước'
  return `Lượt #${String(orderRound(session, order.id)).padStart(2, '0')}`
}

/** "Lượt #01 · 18:05 · Lan" — không có tên người gọi thì bỏ phần tên. */
function lotLabel({ session, order }: BillLot): string {
  return [orderLabel(session, order), gio(order.created_at), callerName(order.created_by_name)].filter(Boolean).join(' · ')
}

export default function PosBillPanel(props: PosBillPanelProps) {
  const { selected, picked, trayColors, busy } = props
  const [tab, setTab] = useState<Tab>('bill')
  const [query, setQuery] = useState('') // ô tìm món; đổi bàn thì panel có key mới nên tự xoá
  const [paying, setPaying] = useState(false)
  const [qtyItem, setQtyItem] = useState<SessionOrderItem | null>(null)
  const [discountOpen, setDiscountOpen] = useState(false)
  // Giữ bản chụp món lúc mở hộp bỏ / tặng — bill tải lại bên dưới không đổi món đang thao tác.
  const [voiding, setVoiding] = useState<{ item: SessionOrderItem; type: 'cancelled' | 'gift' } | null>(null)

  const list = picked.length > 0 ? picked : selected ? [selected] : []
  const name = (s: OpenTableSession) => {
    const tray = trayColors.get(s.session_id)
    return tray ? `Mâm ${tray.index} · ${s.table_number}` : s.table_number
  }

  if (list.length === 0) return null

  // Số tiền thu + giảm giá cả bill (mig 107/108): tính bằng cùng hàm với server, trên tiền hàng CHƯA thu của từng mâm
  // (đơn đã nhận tiền trước không dính giảm giá, cũng không thu lại). Giảm giá lỗi → payable giữ số trước giảm.
  const { goods, paid, discount, payable, error: discountError } = billTotals(list)
  const discountLabel = discountLabelOf(list)
  // Phiên hết hạn (còn nợ) bị RPC từ chối giảm giá ("Phiên đã đóng") — nói rõ thay vì lặng lẽ bỏ qua.
  const expired = list.filter(isExpiredSession)
  const expiredNote = expired.length === 0
    ? null
    : list.length === 1
      ? 'Phiên hết hạn không giảm giá được'
      : `Phiên hết hạn không giảm giá được: ${expired.map((s) => name(s)).join(', ')}`
  const { pending, decided } = tableCalls(list)
  // Nhãn của lượt chờ lâu nhất (nếu đã chờ đủ lâu) — hiện ở hộp cảnh báo của tab Hoá đơn.
  const oldestPendingMs = pending.reduce((m, p) => Math.min(m, new Date(p.o.created_at).getTime()), Infinity)
  const oldestPendingLabel = pending.length > 0 ? staleOrderLabel(oldestPendingMs, props.now) : null
  const pendingTotal = pending.reduce((n, p) => n + p.o.total_amount, 0)
  const pendingUnpaid = pending.reduce((n, p) => n + (p.o.payment_received_at ? 0 : p.o.total_amount), 0)
  const title = list.length > 1 ? `Gộp bill ${list.length} mâm` : name(list[0])
  const isTray = list.length > 1 || trayColors.has(list[0].session_id)

  const preorderOf = (orderId: string) => props.preorders.find((p) => p.orderId === orderId)
  const printPreorder = async (row: ReservationPreorderRow) => {
    const reprint = row.releasedRevision > 0 && !row.needsPrint && !row.needsReview
    const reason = reprint ? prompt('Lý do in lại phiếu') ?? undefined : undefined
    const result = await props.onPrintPreorder(row, reason)
  }
  const preorderButton = (orderId: string, compact = false) => {
    const row = preorderOf(orderId)
    if (!row) return null
    const label = row.needsReview ? 'Duyệt & in 2 liên' : row.needsPrint ? 'In 2 liên' : 'In lại'
    return (
      <button
        type="button"
        disabled={busy}
        onClick={() => void printPreorder(row)}
        className={cn(
          'inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md font-semibold disabled:cursor-not-allowed disabled:opacity-50',
          row.needsReview || row.needsPrint ? 'bg-orange-600 px-2 py-0.5 text-[12px] text-white hover:bg-orange-700' : 'border border-slate-300 bg-white px-1.5 py-0.5 text-[12px] text-slate-700 hover:bg-slate-50',
        )}
        title="In phiếu món đặt trước"
      >
        <Printer className="size-3.5" aria-hidden />{compact ? null : label}
      </button>
    )
  }

  const suaSoLuong = (it: SessionOrderItem) => setQtyItem(it)
  const qtyDialog = qtyItem && (
    <QtyDialog
      key={qtyItem.id}
      item={qtyItem}
      busy={busy}
      onClose={() => setQtyItem(null)}
      onSubmit={(qty, reason, print) => props.onSetItemQuantity(qtyItem.id, qty, reason, print)}
    />
  )

  const discountDialog = discountOpen && (
    <DiscountDialog
      current={currentDiscountOf(list)}
      subtotals={list.map((s) => s.unpaid_total)}
      busy={busy}
      onClose={() => setDiscountOpen(false)}
      onSave={(d) => props.onSetDiscount(list.map((s) => s.session_id), d)}
    />
  )

  const dieuChinh = (item: SessionOrderItem, type: 'cancelled' | 'gift') => setVoiding({ item, type })
  const voidDialog = voiding && (
    <VoidReasonDialog
      key={`${voiding.item.id}:${voiding.type}`}
      item={voiding.item}
      type={voiding.type}
      busy={busy}
      onClose={() => setVoiding(null)}
      onSubmit={(reason, print) => props.onVoidOrderItem(voiding.item.id, voiding.type, reason, print)}
    />
  )

  if (paying) {
    return (
      <>
      {qtyDialog}
      {discountDialog}
      {voidDialog}
      <PaymentView
        title={title}
        list={list}
        goods={goods}
        paid={paid}
        expiredNote={expiredNote}
        discount={discount}
        discountLabel={discountLabel}
        discountError={discountError}
        onEditDiscount={() => setDiscountOpen(true)}
        total={payable}
        bankAccount={props.bankAccount}
        loadBankAccount={props.loadBankAccount}
        loadDebtCustomers={props.loadDebtCustomers}
        busy={busy}
        sessionName={list.length > 1 ? name : undefined}
        onAdjust={dieuChinh}
        onQty={suaSoLuong}
        onRestore={props.onRestoreOrderItem}
        onBack={() => setPaying(false)}
        onDismiss={props.onDismiss}
        onPay={(payment) => props.onPay(list, payment)}
        onPrint={() => props.onPrint(list)}
      />
      </>
    )
  }

  const visual = list.length === 1 ? tableVisualState(list[0]) : 'serving'
  const guest = list.length === 1 ? sessionGuest(list[0]) : null
  const meta = list.length === 1
    ? `${guest ? `${guestLabel(guest)} · ` : ''}Mở lúc ${gio(list[0].opened_at)} · ${list[0].opened_by === 'staff' ? 'nhân viên mở' : 'khách quét QR'}`
    : list.map((s) => {
        const g = sessionGuest(s)
        return g ? `${name(s)} (${g.name})` : name(s)
      }).join(' + ')
  // Gộp bill: mỗi mâm có ghi chú một dòng, kèm tên mâm để biết ghi chú của bàn nào.
  const notes = list.flatMap((s) => {
    const note = sessionNote(s)
    return note ? [{ id: s.session_id, text: list.length > 1 ? `${name(s)}: ${note}` : note }] : []
  })
  const editInfo = list.length === 1 && list[0].status === 'open' ? props.onEditInfo : undefined

  // Đơn đã huỷ (nếu có) không vào hoá đơn — tiền món bị từ chối không được cộng vào dòng gộp.
  const settled = list.flatMap((s) => s.orders.filter((o) => !isReviewableOrder(o) && o.status !== 'cancelled').map((o) => ({ s, o })))
  // Lượt khách / nhân viên gọi đã qua bước duyệt (không còn 'pending') = đã in 2 liên lúc duyệt.
  // Tab Lịch sử = MỌI lượt gọi của bàn (mới nhất trên cùng), ghi rõ ai gọi.
  // Gồm cả lượt bị từ chối (mig 089) — Lịch sử phải đầy đủ để đối chứng; tab Hoá đơn không có chúng.
  const history = billHistory(list)
  const lines = groupBillLines(settled)
  const shownLines = filterBillLines(lines, query)
  // Đơn đặt trước có phiếu để in: dòng riêng trên danh sách, không phụ thuộc ô tìm hay đơn có món hay không.
  const preorderRows = settled.filter(({ o }) => o.order_source === 'reservation_preorder' && preorderOf(o.id))

  return (
    <>
    {qtyDialog}
    {discountDialog}
    {voidDialog}
    <Khung
      icon={isTray ? <Link2 /> : <Receipt />}
      tieuDe={title}
      badge={<>
        {editInfo && (
          <IconButton icon={<Pencil />} label="Sửa tên khách và ghi chú" onClick={() => editInfo(list[0])}
            className="-my-1.5 size-9 shrink-0 text-slate-300 hover:bg-white/10 hover:text-white md:size-9" />
        )}
        <span className={cn('shrink-0 rounded px-1.5 text-[11px] leading-5 font-bold whitespace-nowrap uppercase', STATUS_TONE_CLASSES[TABLE_STATE[visual].tone].solid)}>{BILL_STATE[visual]}</span>
      </>}
      moTa={
        // Tên khách / tên mâm dài và ghi chú hiện đủ chữ. Có trần chiều cao và tự cuộn: đầu bill đứng yên nên cao quá
        // thì đẩy danh sách món và nút Thanh toán ra khỏi màn điện thoại.
        <div data-bill-info="" className="mt-0.5 max-h-24 overflow-y-auto overscroll-contain text-[13px] [color-scheme:dark] [scrollbar-width:thin]">
          <p className="break-words text-slate-300">{meta}</p>
          {notes.map((n) => <p key={n.id} data-session-note="" className="mt-1 break-words whitespace-pre-line text-amber-100">{n.text}</p>)}
        </div>
      }
      onDismiss={props.onDismiss}
      headerExtra={
        /* Hai ô tiền trong đầu bill tối — bản Stitch P03. */
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2">
            {/* Cùng nền với màn Thanh toán: tiền hàng CHƯA thu của các lượt đã duyệt, trước giảm giá. Lượt đã thu trước
                (dữ liệu cũ, trước mig 110) tách riêng để ô này không lớn hơn số sẽ thu. */}
            <p className="text-[11px] font-bold tracking-wide text-slate-400 uppercase">Đã duyệt · chưa thu</p>
            <p className="text-lg font-bold text-white tabular">{dong(goods - pendingUnpaid)}</p>
            {paid > 0 && <p className="text-[12px] text-slate-400">Đã thu trước {dong(paid)}</p>}
            {discount > 0 && !discountError && <p className="text-[12px] text-slate-400">Chưa trừ giảm giá {dong(discount)}</p>}
          </div>
          <div className={cn('rounded-lg border px-3 py-2', pending.length > 0 ? 'border-amber-500/70 bg-amber-500/15' : 'border-slate-700 bg-slate-800')}>
            <p className={cn('text-[11px] font-bold tracking-wide uppercase', pending.length > 0 ? 'text-amber-300' : 'text-slate-400')}>Chờ duyệt mới</p>
            <p className={cn('text-lg font-bold tabular', pending.length > 0 ? 'text-amber-300' : 'text-slate-300')}>{dong(pendingTotal)}</p>
            {pending.length > 0 && <p className="text-[12px] text-amber-200/90">{pending.length} lượt</p>}
          </div>
        </div>
      }
      top={
        <div role="tablist" aria-label="Nội dung bill" className="grid shrink-0 grid-cols-3 border-b border-slate-200 bg-white">
          {([
            ['bill', `Hoá đơn (${lines.length})`, 0],
            ['new', 'Lượt gọi', pending.length],
            ['prints', 'Lịch sử', 0],
          ] as const).map(([value, label, count]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={cn(
                'flex min-h-11 cursor-pointer items-center justify-center gap-1.5 border-b-2 text-sm font-semibold transition-colors',
                tab === value ? 'border-orange-600 text-orange-700' : 'border-transparent text-slate-500 hover:text-slate-900',
              )}
            >
              {label}
              {count > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[11px] leading-5 font-bold text-white tabular">{count}</span>}
            </button>
          ))}
        </div>
      }
      footer={
        <>
          {discountError && (
            <p role="alert" className="mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-semibold text-red-700">
              {discountError}. Mở Thanh toán để sửa giảm giá.
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            {list.length === 1 ? (
              <Button icon={<Plus className="text-orange-600" />} onClick={() => props.onOpenManualOrder(list[0].session_id)} disabled={busy} className="font-semibold">
                Gọi thêm món
              </Button>
            ) : <span />}
            <Button icon={<Printer className="text-blue-600" />} onClick={() => props.onPrint(list)} disabled={busy || !!discountError} className="font-semibold">In tạm tính</Button>
          </div>
          {pending.length > 0 ? (
            <button
              type="button"
              disabled
              className="mt-2 flex min-h-12 w-full cursor-not-allowed items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 text-sm font-bold text-red-700 uppercase"
            >
              <Lock className="size-4" aria-hidden />Khoá thanh toán (còn {pending.length} lượt chờ duyệt)
            </button>
          ) : (
            <Button variant="primary" size="touch" icon={<Receipt />} disabled={busy} onClick={() => setPaying(true)} className="mt-2 w-full text-base font-bold">
              Thanh toán · {dong(payable)}
            </Button>
          )}
        </>
      }
    >
      {list.length === 1 && list[0].needs_review && (
        <Banner tone="warning" title={`${sessionTimeoutMessage(list[0].idle_timeout_minutes)} nên bàn đã mở khoá`} className="mb-3">
          Còn <b className="font-semibold tabular">{dong(list[0].unpaid_total)} chưa thu</b>.
        </Banner>
      )}

      {tab === 'bill' && (
        <>
          {pending.length > 0 && (
            <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5">
              <div className="flex min-w-0 items-start gap-2">
                <BellRing className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-amber-900">Có {pending.length} lượt món đang chờ duyệt!</p>
                  <p className="text-[13px] text-amber-800 tabular">Tổng chờ: <b className="font-bold">{dong(pendingTotal)}</b></p>
                  {oldestPendingLabel && <p className="text-[13px] font-semibold text-amber-800 tabular">{oldestPendingLabel}</p>}
                </div>
              </div>
              <button type="button" onClick={() => setTab('new')} className="min-h-9 shrink-0 cursor-pointer rounded-lg bg-amber-500 px-3 text-[13px] font-bold whitespace-nowrap text-white hover:bg-amber-600">
                Duyệt ngay →
              </button>
            </div>
          )}

          {preorderRows.map(({ s, o }) => (
            <div key={o.id} className="mb-3 flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2 py-1.5 text-[13px] text-slate-600">
              <span className="min-w-0"><b className="font-semibold text-slate-700">{orderLabel(s, o)}</b> · {gio(o.created_at)}{list.length > 1 ? ` · ${name(s)}` : ''}</span>
              {preorderButton(o.id)}
            </div>
          ))}

          {lines.length === 0 ? (
            <EmptyState>{pending.length > 0 ? 'Chưa có lượt nào được duyệt.' : 'Mâm này chưa gọi món nào.'}</EmptyState>
          ) : (
            <div>
              <BillSearch query={query} onChange={setQuery} shown={shownLines.length} total={lines.length} />
              {shownLines.length > 0 && (
                <div className="grid grid-cols-[minmax(0,1fr)_40px_92px_28px] gap-2 border-b border-slate-200 pb-1.5 text-[11px] font-bold tracking-wide text-slate-500 uppercase">
                  <span>Tên món</span><span className="text-center">SL</span><span className="text-right">Thành tiền</span><span />
                </div>
              )}
              {/* Giữ mounted cả khi lọc ra rỗng để dòng đang mở không bị đóng lại. */}
              <BillLines lines={shownLines} labelOf={lotLabel} sessionName={list.length > 1 ? name : undefined}
                busy={busy} onAdjust={dieuChinh} onQty={suaSoLuong} onRestore={props.onRestoreOrderItem} />
            </div>
          )}

          {discount > 0 && !discountError && (
            <p className="mt-3 flex items-center justify-between rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm">
              <span className="font-semibold text-slate-700">Giảm giá{discountLabel ? ` (${discountLabel})` : ''}</span>
              <b className="font-bold text-orange-700 tabular">−{dong(discount)}</b>
            </p>
          )}

          <OtherActions {...props} list={list} />
        </>
      )}

      {tab === 'new' && (
        pending.length === 0 && decided.length === 0 ? (
          <EmptyState>Bàn này chưa có lượt gọi nào.</EmptyState>
        ) : (
          <>
          {pending.length === 0 && <p className="text-[13px] text-slate-500">Không có lượt nào chờ duyệt.</p>}
          {pending.length > 0 && <ul aria-label="Lượt chờ duyệt" className="space-y-3">
            {pending.map(({ s, o }) => {
              const staff = o.order_source === 'staff'
              const stale = staleOrderLabel(new Date(o.created_at).getTime(), props.now)
              return (
                <li key={o.id} className={cn('overflow-hidden rounded-xl border', staff ? 'border-blue-200' : 'border-orange-200')}>
                  <div className={cn('flex items-center justify-between gap-2 px-3 py-2', staff ? 'bg-blue-50' : 'bg-orange-50')}>
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={cn('inline-flex min-w-0 items-center gap-1 rounded px-1.5 text-[11px] leading-5 font-bold text-white', !callerName(o.created_by_name) && 'uppercase', staff ? 'bg-blue-600' : 'bg-orange-600')}>
                        {staff ? <UserRound className="size-3 shrink-0" aria-hidden /> : <Smartphone className="size-3 shrink-0" aria-hidden />}
                        <span className="truncate">{orderCallerLabel(o.order_source, o.created_by_name)}</span>
                      </span>
                      <b className="shrink-0 text-sm font-bold whitespace-nowrap text-slate-900">{orderLabel(s, o)}</b>
                    </span>
                    <span className="flex shrink-0 items-center gap-1 text-[12px] text-slate-500 tabular">
                      <Clock3 className="size-3.5" aria-hidden />{stale ? <span className="font-semibold text-amber-700">{stale}</span> : gio(o.created_at)}{list.length > 1 ? ` · ${name(s)}` : ''}
                    </span>
                  </div>
                  <div className="bg-white p-3">
                    <ul className="space-y-1.5">
                      {o.items.filter((i) => i.void_type !== 'cancelled').map((i) => (
                        <li key={i.id} className="flex justify-between gap-3 text-sm">
                          <span className="min-w-0 text-slate-900">
                            <b className="font-bold text-orange-600 tabular">{i.quantity}x</b> {i.name}
                            {i.toppings.length > 0 && <span className="block text-[12px] text-slate-500">+ {i.toppings.map((t) => t.name).join(', ')}</span>}
                          </span>
                          <span className="shrink-0 font-bold text-slate-900 tabular">{dong(lineAmount(i))}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3 grid grid-cols-[1fr_auto] gap-2 border-t border-slate-100 pt-3">
                      <Button variant="primary" icon={<Printer />} onClick={() => props.onConfirmOrder(o.id)} disabled={busy} className="font-bold">Duyệt &amp; in bếp</Button>
                      <Button icon={<X />} onClick={() => props.onRejectOrder(o.id)} disabled={busy} className="border-red-200 bg-red-50 font-semibold text-red-700 hover:bg-red-100 hover:text-red-800">Từ chối lượt</Button>
                    </div>
                  </div>
                </li>
              )
            })}
            <li className="text-[13px] text-slate-500">Duyệt xong in 2 liên: phiếu bếp + phiếu đặt ở bàn khách.</li>
          </ul>}
          {decided.length > 0 && (
            <section aria-label="Lịch sử duyệt" className="mt-4">
              <h3 className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">Lịch sử duyệt ({decided.length})</h3>
              <ul className="mt-2 space-y-2">
                {decided.map(({ s, o, decision }) => (
                  <DecidedCall key={o.id} order={o} decision={decision} label={orderLabel(s, o)} sessionName={list.length > 1 ? name(s) : undefined} />
                ))}
              </ul>
            </section>
          )}
          </>
        )
      )}

      {tab === 'prints' && (
        history.length === 0 ? (
          <EmptyState>Bàn này chưa gọi lượt nào.</EmptyState>
        ) : (
          <>
            <ul className="space-y-2">
              {history.map(({ s, o, rejected }) => {
                const tag = sourceTag(o)
                const caller = callerName(o.created_by_name)
                const waiting = !rejected && isReviewableOrder(o)
                const reason = rejected ? rejectReasonLabel(o.rejection_reason_code, o.rejection_reason_note) : null
                return (
                  <li key={o.id} className={cn('flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm', rejected ? 'border-red-200 bg-red-50/60' : waiting ? 'border-amber-300 bg-white' : 'border-slate-200 bg-white')}>
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={cn('shrink-0 rounded px-1.5 text-[11px] leading-5 font-bold text-white', tag.className)}>{tag.label}</span>
                      <span className="min-w-0">
                        <b className="font-semibold text-slate-900">{caller ? `${caller} · ` : ''}{orderLabel(s, o)}</b>
                        <span className="text-slate-500"> · {gio(o.created_at)} · {o.items.length} món{list.length > 1 ? ` · ${name(s)}` : ''}</span>
                        {waiting && <span className="ml-1 text-[12px] font-semibold text-amber-700">· chờ duyệt</span>}
                        {rejected && (
                          <span className="block text-[13px] text-red-700">
                            <b className="font-semibold">Đã từ chối</b>
                            {o.rejected_at ? ` lúc ${gio(o.rejected_at)}` : ''}
                            {reason ? ` · ${reason}` : ''} · không tính tiền
                          </span>
                        )}
                      </span>
                    </span>
                    {o.order_source === 'reservation_preorder'
                      ? preorderButton(o.id, true)
                      : !waiting && !rejected && (
                        <IconButton icon={<Printer />} label={`In lại ${orderLabel(s, o)}`} onClick={() => props.onPrintOrder(o.id)} className="size-8 shrink-0 md:size-8" />
                      )}
                  </li>
                )
              })}
            </ul>
            <p className="mt-2 text-[13px] text-slate-500">Bấm icon in để in lại một lượt (kẹt giấy, hết giấy). In lại không làm lệch bill.</p>
          </>
        )
      )}
    </Khung>
    </>
  )
}

const DECISION: Record<CallDecision['kind'], { label: string; className: string }> = {
  approved: { label: 'Đã duyệt', className: 'text-emerald-700' },
  rejected: { label: 'Đã từ chối', className: 'text-red-700' },
  auto: { label: 'Tự vào bếp, không cần duyệt', className: 'text-slate-600' },
}

/** Một lượt đã xử lý ở tab Lượt gọi: ai gọi, gọi món gì, ai duyệt / từ chối lúc nào. */
export function DecidedCall({ order: o, decision, label, sessionName }: {
  order: SessionOrderRow
  decision: CallDecision
  label: string
  sessionName?: string
}) {
  const rejected = decision.kind === 'rejected'
  const { label: verdict, className } = DECISION[decision.kind]
  const reason = rejected ? rejectReasonLabel(o.rejection_reason_code, o.rejection_reason_note) : null
  const detail = [decision.at ? `lúc ${gio(decision.at)}` : null, callerName(decision.by)].filter(Boolean).join(' · ')
  return (
    <li className={cn('rounded-lg border px-3 py-2.5 text-sm', rejected ? 'border-red-200 bg-red-50/60' : 'border-slate-200 bg-white')}>
      <p className="flex items-baseline justify-between gap-2">
        <span className="min-w-0"><b className="font-semibold text-slate-900">{label}</b><span className="text-slate-500"> · {gio(o.created_at)}{sessionName ? ` · ${sessionName}` : ''}</span></span>
        <span className={cn('shrink-0 font-semibold tabular', rejected ? 'text-slate-500 line-through' : 'text-slate-900')}>{dong(o.total_amount)}</span>
      </p>
      <p className="text-[13px] text-slate-500">{orderCallerLabel(o.order_source, o.created_by_name)}</p>
      <p className="mt-0.5 text-slate-700">{o.items.map((i) => `${i.quantity}x ${i.name}${i.void_type === 'cancelled' ? ' (đã bỏ)' : ''}`).join(', ')}</p>
      <p className={cn('mt-1 text-[13px]', className)}>
        <b className="font-semibold">{verdict}</b>{detail ? ` ${detail}` : ''}{reason ? ` · ${reason}` : ''}
      </p>
    </li>
  )
}

/** Mig 098: sửa nhanh số lượng khi khách / nhân viên gọi sai. Lý do bắt buộc — lưu để xem trong báo cáo.
 *  Bớt về 0 thì dùng "Bỏ món" (có audit riêng), nên số lượng tối thiểu là 1. */
export function QtyDialog({ item, busy, onClose, onSubmit }: {
  item: SessionOrderItem
  busy: boolean
  onClose: () => void
  onSubmit: (qty: number, reason: string, print: boolean) => Promise<BillEditResult>
}) {
  const [qty, setQty] = useState(item.quantity)
  const [reason, setReason] = useState('')
  const [pressed, setPressed] = useState<'silent' | 'print'>('silent')
  const edit = useBillEdit(busy, onClose)
  const locked = busy || edit.sending
  const editQty = (value: number) => { setQty(Math.min(999, Math.max(1, value))); edit.clearError() }
  const editReason = (value: string) => { setReason(value); edit.clearError() }
  const changed = qty !== item.quantity
  const ok = changed && qty >= 1 && reason.trim().length > 0
  const submit = (print: boolean) => {
    if (edit.sending) return
    setPressed(print ? 'print' : 'silent')
    void edit.run(() => onSubmit(qty, reason.trim(), print))
  }
  return (
    <Dialog
      open
      onClose={edit.close}
      dismissible={!locked}
      title={`Sửa số lượng · ${item.name}`}
      description="Bớt hẳn món thì dùng Bỏ món. Lý do được ghi lại để xem trong báo cáo."
      footer={
        <>
          {edit.error && <p role="alert" className="w-full rounded-lg border border-critical-border bg-critical-bg px-3 py-2 text-sm text-critical">{edit.error}</p>}
          <Button onClick={edit.close} disabled={locked}>Huỷ</Button>
          <QtyDialogButtons cut={qty < item.quantity} ready={ok} sending={edit.sending ? pressed : null} busy={busy} onSubmit={submit} />
        </>
      }
    >
      <div className="flex items-center justify-center gap-3">
        <IconButton icon={<Minus />} label="Bớt 1" onClick={() => editQty(qty - 1)} disabled={locked || qty <= 1} className="size-11 border border-slate-300" />
        <Input
          aria-label="Số lượng mới"
          inputMode="numeric"
          value={String(qty)}
          disabled={locked}
          onChange={(e) => editQty(parseInt(e.target.value.replace(/\D/g, ''), 10) || 1)}
          className="w-20 text-center text-2xl font-bold tabular"
        />
        <IconButton icon={<Plus />} label="Thêm 1" onClick={() => editQty(qty + 1)} disabled={locked} className="size-11 border border-slate-300" />
      </div>
      <p className="mt-2 text-center text-[13px] text-slate-500 tabular">
        Đang là {item.quantity}{changed ? ` → ${qty}` : ''}
      </p>
      <label className="mt-3 block text-[13px] font-semibold text-slate-700" htmlFor="pos-qty-reason">
        Lý do (bắt buộc)
        <Input
          id="pos-qty-reason"
          value={reason}
          maxLength={200}
          placeholder="VD: khách gọi nhầm, nhân viên bấm thừa"
          disabled={locked}
          onChange={(e) => editReason(e.target.value)}
          className="mt-1"
        />
      </label>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {QTY_REASONS.map((r) => (
          <button key={r} type="button" disabled={locked} onClick={() => editReason(r)} className="cursor-pointer rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[12px] text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
            {r}
          </button>
        ))}
      </div>
    </Dialog>
  )
}

/** Nút lưu của hộp Số lượng. In phiếu huỷ chỉ khi GIẢM: tăng thì không có gì để báo bếp huỷ. */
export function QtyDialogButtons({ cut, ready, sending, busy, onSubmit }: {
  cut: boolean
  ready: boolean
  /** Nút nào đang gửi. */
  sending: 'silent' | 'print' | null
  busy: boolean
  onSubmit: (print: boolean) => void
}) {
  const saving = sending === 'silent' || (busy && sending === null)
  return (
    <>
      <Button variant="primary" isLoading={saving} disabled={!ready || sending === 'print'} onClick={() => onSubmit(false)}>Lưu số lượng</Button>
      {cut && (
        <Button isLoading={sending === 'print'} disabled={!ready || saving} onClick={() => onSubmit(true)}>Lưu &amp; in phiếu huỷ</Button>
      )}
    </>
  )
}

const QTY_REASONS = ['Khách gọi nhầm', 'Nhân viên bấm nhầm', 'Khách gọi thêm', 'Bếp báo hết bớt phần']

function OtherActions({ list, freeTables, otherSessions, busy, onReset, onAddTable, onMergeInto, onReleaseHost, onClearPick, picked, moveTargets, moveAreas, onMoveTable, onMoveTray }: PosBillPanelProps & { list: OpenTableSession[] }) {
  if (list.length > 1) {
    return picked.length > 0 ? <Button variant="ghost" onClick={onClearPick} className="mt-3 w-full">Bỏ chọn {picked.length} mâm</Button> : null
  }
  const s = list[0]
  return (
    <details className="mt-4 rounded-xl border border-slate-200 p-3">
      <summary className="cursor-pointer text-sm font-semibold text-slate-700">Thao tác khác</summary>
      <MoveTableControl session={s} targets={moveTargets} areas={moveAreas} busy={busy} onMove={onMoveTable} onMoveTray={onMoveTray} />
      <label className="mt-3 block text-[13px] text-slate-500" htmlFor="pos-bill-add-table">Thêm bàn trống vào mâm này</label>
      <div className="mt-1">
        <Select id="pos-bill-add-table" disabled={busy || freeTables.length === 0} defaultValue=""
          onChange={(e) => { const v = e.target.value; e.target.value = ''; if (v) onAddTable(s.session_id, v) }}>
          <option value="">— chọn bàn trống —</option>
          {freeTables.map((t) => <option key={t.id} value={t.id}>{t.table_number}</option>)}
        </Select>
      </div>
      <label className="mt-3 block text-[13px] text-slate-500" htmlFor="pos-bill-merge-into">Nhập bàn này vào một mâm khác (gộp cả đơn)</label>
      <div className="mt-1">
        <Select id="pos-bill-merge-into" disabled={busy || otherSessions.length === 0} defaultValue=""
          onChange={(e) => { const v = e.target.value; e.target.value = ''; if (v) onMergeInto(s.session_id, v) }}>
          <option value="">— chọn mâm đích —</option>
          {otherSessions.map((o) => <option key={o.session_id} value={o.session_id}>{o.table_number}</option>)}
        </Select>
      </div>
      <Button onClick={() => onReleaseHost(s.session_id)} disabled={busy} className="mt-3 w-full">Nhả quyền gọi món (khách hết pin / đổi máy)</Button>
      <Button variant="danger" onClick={() => onReset(s)} disabled={busy} className="mt-2 w-full" title="Huỷ đơn chưa nấu và chưa thu tiền, đóng phiên">
        Bỏ bàn (không thu tiền)
      </Button>
    </details>
  )
}

/** Chuyển bàn. Phiên 1 bàn: chọn bàn đích. Mâm nhiều bàn: chọn "Đổi một bàn" (chọn bàn cần đổi rồi bàn đích,
 *  đổi từng bàn một) hoặc "Chuyển cả mâm sang một bàn" (mọi bàn của mâm dồn vào MỘT bàn trống). */
function MoveTableControl({ session, targets, areas, busy, onMove, onMoveTray }: {
  session: OpenTableSession
  targets: MoveTarget[]
  areas: StaffArea[]
  busy: boolean
  onMove: (sessionId: string, fromTableId: string, toTableId: string) => void
  onMoveTray: (sessionId: string, toTableId: string) => void
}) {
  const [fromId, setFromId] = useState('')
  const [mode, setMode] = useState<'one' | 'tray'>('one')
  const multi = session.tables.length > 1
  const tray = multi && mode === 'tray'
  // Sau khi chuyển, bàn vừa đổi không còn trong mâm → bỏ lựa chọn cũ, không để lại id lạc.
  const from = multi ? (session.tables.some((t) => t.id === fromId) ? fromId : '') : session.tables[0]?.id ?? session.table_id
  const groups = groupTablesByArea(targets, areas)
  const needFrom = multi && !tray && !from
  return (
    <div>
      {multi && (
        <div role="radiogroup" aria-label="Cách chuyển bàn" className="mt-3 grid grid-cols-2 gap-1.5">
          {([['one', 'Đổi một bàn'], ['tray', 'Chuyển cả mâm sang một bàn']] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={mode === value}
              disabled={busy}
              onClick={() => setMode(value)}
              className={cn(
                'min-h-10 cursor-pointer rounded-lg border px-2 py-1.5 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-60',
                mode === value ? 'border-orange-600 bg-orange-50 text-orange-700' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {multi && !tray && (
        <>
          <label className="mt-3 block text-[13px] text-slate-500" htmlFor="pos-bill-move-from">Bàn cần đổi</label>
          <div className="mt-1">
            <Select id="pos-bill-move-from" disabled={busy} value={from} onChange={(e) => setFromId(e.target.value)}>
              <option value="">— chọn bàn trong mâm —</option>
              {session.tables.map((t) => <option key={t.id} value={t.id}>{t.table_number}</option>)}
            </Select>
          </div>
        </>
      )}
      <label className="mt-3 block text-[13px] text-slate-500" htmlFor="pos-bill-move-to">
        {tray ? `Chuyển cả mâm (${session.table_number}) sang bàn trống` : 'Chuyển sang bàn trống'}
      </label>
      <div className="mt-1">
        <Select id="pos-bill-move-to" disabled={busy || needFrom || targets.length === 0} defaultValue=""
          onChange={(e) => {
            const v = e.target.value
            e.target.value = ''
            if (!v) return
            if (tray) onMoveTray(session.session_id, v)
            else if (from) onMove(session.session_id, from, v)
          }}>
          <option value="">{needFrom ? '— chọn bàn cần đổi trước —' : targets.length === 0 ? '— không còn bàn trống —' : '— chọn bàn đích —'}</option>
          {groups.map((g) => (
            <optgroup key={g.area?.id ?? 'none'} label={g.area?.name ?? (areas.length > 0 ? 'Chưa phân khu' : 'Bàn trống')}>
              {g.tables.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.table_number}{t.laterReservationAt ? ` · có khách đặt lúc ${gio(t.laterReservationAt)}` : ''}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </div>
    </div>
  )
}

/** Phiên đã hết hạn (đóng nhưng còn nợ): server không nhận giảm giá cho nó. */
const isExpiredSession = (s: OpenTableSession) => s.needs_review || s.status === 'closed'

/** "10%" khi mọi mâm đang giảm cùng một mức %; còn lại (VNĐ, mỗi mâm một mức, không giảm) → rỗng. */
function discountLabelOf(list: OpenTableSession[]): string {
  const ds = list.map(sessionDiscountOf)
  const first = ds[0]
  if (!first || first.type !== 'percent') return ''
  return ds.every((d) => d?.type === 'percent' && d.value === first.value) ? `${first.value}%` : ''
}

/** Giảm giá đang áp, để mở sẵn trong hộp: 1 mâm → đúng ý định của nó; gộp bill đồng đều % → % đó; còn lại → tổng VNĐ. */
function currentDiscountOf(list: OpenTableSession[]): BillDiscount {
  if (list.length === 1) return sessionDiscountOf(list[0])
  if (discountLabelOf(list)) return sessionDiscountOf(list[0])
  const sum = combinedDiscount(list)
  return sum > 0 ? { type: 'amount', value: sum } : null
}

/** Màn Thanh toán & đóng mâm — bản Stitch P04. */
export function PaymentView({ title, list, goods, paid, expiredNote, discount, discountLabel, discountError, onEditDiscount, total, bankAccount: pageBankAccount, loadBankAccount, loadDebtCustomers, busy, sessionName, onAdjust, onQty, onRestore, onBack, onDismiss, onPay, onPrint }: {
  title: string
  list: OpenTableSession[]
  /** Tổng tiền hàng CHƯA thu (trước giảm giá) — nền của giảm giá và của số tiền thu. */
  goods: number
  /** Các đơn đã nhận tiền trước (không thu lại) — hiện riêng để phép tính nhìn thấy được. */
  paid: number
  /** Có phiên hết hạn trong bill → không giảm giá được; null = giảm giá bình thường. */
  expiredNote: string | null
  /** Số tiền giảm cả bill (0 = không giảm). */
  discount: number
  /** "10%" khi giảm theo %, rỗng khi giảm VNĐ / không giảm. */
  discountLabel: string
  /** validateDiscount khác null → khoá nút thu + in, hiện chữ đỏ. */
  discountError: string | null
  onEditDiscount: () => void
  /** Khách cần trả = tiền hàng − giảm giá. */
  total: number
  bankAccount?: BankAccountFields | null
  loadBankAccount?: () => Promise<BankAccountFields | null>
  loadDebtCustomers: LoadDebtCustomers
  busy: boolean
  /** Bill gộp nhiều mâm: tên đầu từng nhóm món. */
  sessionName?: (session: OpenTableSession) => string
  onAdjust: (item: SessionOrderItem, type: 'cancelled' | 'gift') => void
  onQty: (item: SessionOrderItem) => void
  onRestore: (itemId: string) => void
  onBack: () => void
  onDismiss: () => void
  onPay: (payment: PosPayment) => void
  onPrint: () => void
}) {
  const [method, setMethod] = useState<PayMethod>('cash')
  // Tài khoản mới đọc lúc mở màn này ưu tiên hơn bản của trang (có thể đã cũ nếu máy khác vừa đổi tài khoản).
  const [freshBank, setFreshBank] = useState<BankAccountFields | null>(null)
  const loadBankRef = useRef(loadBankAccount)
  useEffect(() => {
    // chỉ đọc một lần mỗi lần mở màn Thanh toán
    const load = loadBankRef.current
    if (!load) return
    let live = true
    load().then((b) => { if (live && b) setFreshBank(b) }, () => undefined)
    return () => { live = false }
  }, [])
  const bankAccount = freshBank ?? pageBankAccount
  const [cashText, setCashText] = useState('')
  const [bankText, setBankText] = useState('')
  const [givenText, setGivenText] = useState('')
  // Mỗi lần mở màn lại bật sẵn: bỏ tích chỉ cho đúng bill này.
  const [printBill, setPrintBill] = useState(true)
  // Một mã cho cả lần mở màn này, kể cả bấm lại sau lỗi: lần trước lỗi thì server đã huỷ cả giao dịch; lần
  // trước mất mạng mà server đã thu thì cùng mã trả 'already' — bấm hai lần không thành hai khoản thu.
  const [clientRequestId] = useState(() => crypto.randomUUID())
  // Mig 123 — ghi nợ: Kết hợp + "Ghi nợ phần còn lại", hoặc Ghi nợ cả bill. Khách nợ chọn / thêm ở DebtCustomerPicker.
  // Đổi khách sau một lần lỗi mạng KHÔNG sinh mã mới: cùng clientRequestId, server trả 'already' nếu đã ghi.
  const [debtRest, setDebtRest] = useState(false)
  // Ô Kết hợp thu ngân gõ sau cùng; ô kia là ô tự điền (bật "Ghi nợ phần còn lại" chỉ xoá ô tự điền).
  const [lastTyped, setLastTyped] = useState<'cash' | 'bank' | null>(null)
  const [debtChoice, setDebtChoice] = useState<DebtCustomerChoice | null>(null)
  const [debtCustomers, setDebtCustomers] = useState<{ list: DebtCustomerSummary[] | null; loading: boolean; error: string | null }>(
    { list: null, loading: false, error: null },
  )
  // Một nguồn: phần tiền mặt / chuyển khoản / ghi nợ lấy từ chính các dòng sẽ gửi khi hợp lệ (paymentDraft).
  // bankPart giữ nghĩa "phần chuyển khoản" (VietQR + nhắc nghe loa đọc số này).
  const draft = paymentDraft(total, method, parseVnd(cashText), parseVnd(bankText), method === 'mixed' && debtRest)
  const cashPart = draft.cash
  const bankPart = draft.bank
  const debtPart = draft.debt
  const draftError = draft.error
  // Danh sách khách nợ: tải MỘT lần, lúc lần đầu chọn "Ghi nợ" hoặc bật "Ghi nợ phần còn lại" (hai cửa duy nhất sinh
  // phần ghi nợ). Không poll. Lỗi → nút Thử lại trong picker gọi lại taiKhachNo.
  const debtLoadStarted = useRef(false)
  const taiKhachNo = () => {
    debtLoadStarted.current = true
    setDebtCustomers({ list: null, loading: true, error: null })
    loadDebtCustomers().then(
      (r) => setDebtCustomers(r.ok ? { list: r.customers, loading: false, error: null } : { list: null, loading: false, error: r.error }),
      () => setDebtCustomers({ list: null, loading: false, error: 'Không tải được danh sách khách nợ' }),
    )
  }
  const canTaiKhachNo = () => { if (!debtLoadStarted.current) taiKhachNo() }
  const given = parseVnd(givenText)
  const change = cashChange(cashPart, given)
  // Mã QR: chuyển khoản = cả số cần thu, kết hợp = phần chuyển khoản. Giảm giá lỗi thì số cần thu chưa chốt → không QR.
  // useMemo vì màn này render lại liên tục (mỗi phím gõ), tránh dựng lại chuỗi EMVCo khi đầu vào không đổi.
  // list đổi tham chiếu mỗi lần poll → khoá bằng định danh phiên + bàn (JSON nên tên bàn có dấu phẩy không gây trùng khoá).
  const sessionKey = JSON.stringify(list.map((s) => [s.session_id, s.table_number]))
  const qrSessions = useMemo(
    () => (JSON.parse(sessionKey) as [string, string][]).map(([sessionId, tableLabel]) => ({ sessionId, tableLabel })),
    [sessionKey],
  )
  const qr = useMemo(
    () => (discountError ? null : buildBillQr({ bank: bankAccount, amount: paymentQrAmount({ method, total, bankPart, draftError }), sessions: qrSessions })),
    [discountError, bankAccount, method, total, bankPart, draftError, qrSessions],
  )
  const rows = list.flatMap((s) => s.orders.filter((o) => o.status !== 'cancelled').map((o) => ({ s, o })))
  const items = rows.flatMap(({ o }) => o.items)
  const lines = groupBillLines(rows)
  const short = cashPart > 0 && change.kind === 'short'
  // Khách đưa vượt giới hạn integer của server → khoá nút, PaymentMethodFields báo lỗi tiếng Việt.
  // Có phần ghi nợ mà chưa chọn khách hợp lệ → khoá nút thu (server cũng từ chối 'Chọn khách ghi nợ').
  const debtError = debtPart > 0 ? debtChoiceError(debtChoice) : null
  const blocked = short || !!draft.error || !!discountError || (cashPart > 0 && !!cashGivenError(given)) || debtError !== null

  const chonPhuongThuc = (m: PayMethod) => {
    setMethod(m)
    setGivenText('') // tiền khách đưa so với phần tiền mặt, đổi phương thức thì phần đó đổi
    if (m !== 'mixed') setDebtRest(false)
    if (m === 'debt') canTaiKhachNo()
  }
  // Bật: xoá ô TỰ ĐIỀN (ô không gõ sau cùng), giữ số thu ngân đã gõ → phần thiếu thành nợ. Tắt: ô tự điền lại là
  // phần còn lại của ô đã gõ. Không bao giờ xoá số thu ngân tự gõ (debtRestBoxes).
  const doiGhiNoPhanConLai = (on: boolean) => {
    setDebtRest(on)
    const boxes = debtRestBoxes({ on, total, cashText, bankText, lastTyped })
    setCashText(boxes.cashText)
    setBankText(boxes.bankText)
    if (on) canTaiKhachNo()
  }
  // Ghi nợ phần còn lại: gõ một ô KHÔNG tự điền ô kia (phần thiếu là nợ); tắt thì như cũ.
  const goTienMat = (text: string) => {
    setCashText(text)
    setLastTyped('cash')
    if (debtRest) return
    const other = fillOtherSide(total, parseVnd(text))
    setBankText(other === null ? '' : other.toLocaleString('vi-VN'))
  }
  const goChuyenKhoan = (text: string) => {
    setBankText(text)
    setLastTyped('bank')
    if (debtRest) return
    const other = fillOtherSide(total, parseVnd(text))
    setCashText(other === null ? '' : other.toLocaleString('vi-VN'))
  }
  const thu = () => onPay({ lines: draft.lines, cashGiven: cashPart > 0 ? given : null, clientRequestId, debtCustomer: debtPart > 0 ? debtChoice : null, printBill })
  // Giảm giá ĐANG LƯU trên phiên. Lỗi (vd giảm VNĐ > tiền hàng sau khi bỏ món) thì `discount` = 0 để số thu giữ
  // nguyên trước giảm, nhưng vẫn phải cho thu ngân thấy mức đã đặt và sửa nó — không hiện "Thêm giảm giá".
  const storedDiscount = discountError ? combinedDiscount(list) : discount
  const giftCount = items.filter((i) => i.void_type === 'gift').length
  const voidsWaiting = pendingVoidCount(list)

  return (
    <Khung
      icon={<Receipt />}
      tieuDe="Thanh toán"
      moTa={`Đóng mâm · ${title}`}
      lead={<IconButton icon={<ArrowLeft />} label="Quay lại bill" onClick={onBack} className="text-white hover:bg-white/10 hover:text-white" />}
      right={
        <div className="text-right">
          <p className="text-[11px] font-bold tracking-wide text-slate-400 uppercase">Cần thu</p>
          <p className="text-xl font-bold text-orange-400 tabular">{dong(total)}</p>
        </div>
      }
      onDismiss={onDismiss}
      footer={
        <>
          {method === 'mixed' && !draft.error && total > 0 && (
            <p className="mb-2 text-center text-[13px] text-slate-600 tabular">
              Tiền mặt {dong(cashPart)} · Chuyển khoản {dong(bankPart)}{debtPart > 0 && ` · Ghi nợ ${dong(debtPart)}`}
            </p>
          )}
          {/* Nút thu khoá mà không nói vì sao thì thu ngân tưởng máy treo (test CONG-NO bài 4). Chỉ khi CHƯA chọn ai:
              lỗi của ô khách mới (tên / SĐT) đã hiện ngay dưới ô trong DebtCustomerPicker. */}
          {debtPart > 0 && debtChoice === null && (
            <p className="mb-2 text-center text-[13px] font-semibold text-amber-700">Chọn khách ghi nợ</p>
          )}
          <label className="mb-1 flex min-h-11 cursor-pointer items-center gap-2.5 text-[15px] font-semibold text-slate-900">
            <input type="checkbox" checked={printBill} disabled={busy} onChange={(e) => setPrintBill(e.target.checked)} className="size-5 accent-primary" />
            In hoá đơn khi thu
          </label>
          <Button variant="primary" size="touch" icon={<Banknote />} isLoading={busy} disabled={blocked} onClick={thu} className="w-full text-base font-bold whitespace-nowrap">
            {payButtonLabel(method, total, printBill)}
          </Button>
          <Button icon={<Printer className="text-blue-600" />} onClick={onPrint} disabled={busy || !!discountError} className="mt-2 w-full font-semibold">In tạm tính</Button>
          <p className="mt-2 text-[12px] text-slate-500">Máy in lỗi vẫn thu tiền bình thường, in lại ở Hoá đơn.</p>
        </>
      }
    >
      {/* Chỉ nhắc, không khoá nút thu: tiền đang tính cả món chưa duyệt huỷ. */}
      {voidsWaiting > 0 && <Banner tone="warning" title={`Còn ${voidsWaiting} món đang xin huỷ`} className="mb-3" />}
      <section className="rounded-xl border border-slate-200 bg-white p-3">
        <h3 className="flex items-center justify-between gap-2 text-[12px] font-bold tracking-wide text-slate-700 uppercase">
          <span className="flex items-center gap-1.5"><Receipt className="size-4 text-orange-600" aria-hidden />Món đã dùng &amp; điều chỉnh</span>
          <span className="font-semibold text-slate-400 normal-case">{lines.length} món</span>
        </h3>
        <div className="mt-2">
          <BillLines lines={lines} labelOf={lotLabel} sessionName={sessionName} busy={busy} onAdjust={onAdjust} onQty={onQty} onRestore={onRestore} />
        </div>
      </section>

      <section className="mt-3 rounded-xl border border-orange-200 bg-orange-50 p-3">
        {paid > 0 && <p className="mb-1 flex justify-between text-[13px] text-slate-600"><span>Đã thu trước (không tính vào bill này)</span><span className="tabular">{dong(paid)}</span></p>}
        <p className="flex justify-between text-sm text-slate-700"><span>Tổng tiền hàng</span><span className="font-semibold tabular">{dong(goods)}</span></p>
        <p className="mt-1 flex items-center justify-between gap-2 text-sm text-slate-700">
          <span>Giảm giá{discountLabel && !discountError ? ` (${discountLabel})` : ''}</span>
          {expiredNote ? (
            // Bill gộp có mâm hết hạn: không sửa được giảm giá, nhưng mâm còn mở vẫn được trừ → hiện số để
            // Tổng tiền hàng − Giảm giá = Khách cần trả cộng được bằng mắt.
            storedDiscount > 0 ? (
              <span className={cn('font-semibold tabular', discountError ? 'text-red-700' : 'text-orange-700')}>−{dong(storedDiscount)}</span>
            ) : null
          ) : (
            <button
              type="button"
              onClick={onEditDiscount}
              disabled={busy}
              aria-label="Sửa giảm giá hoá đơn"
              className={cn(
                'min-h-9 cursor-pointer rounded-md border bg-white px-2.5 font-semibold tabular disabled:cursor-not-allowed disabled:opacity-60',
                discountError ? 'border-red-300 text-red-700 hover:bg-red-50' : 'border-orange-300 text-orange-700 hover:bg-orange-100',
              )}
            >
              {discountError ? `Sửa −${dong(storedDiscount)}` : storedDiscount > 0 ? `−${dong(storedDiscount)}` : 'Thêm giảm giá'}
            </button>
          )}
        </p>
        {expiredNote && <p className="mt-1 text-[13px] text-slate-600">{expiredNote}</p>}
        {discountError && <p role="alert" className="mt-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[13px] font-semibold text-red-700">{discountError}</p>}
        {giftCount > 0 && <p className="mt-1 flex justify-between text-[13px] text-slate-600"><span>Món tặng (tính 0đ)</span><span className="tabular">{giftCount} món</span></p>}
        <p className="mt-2 flex items-end justify-between gap-2 border-t border-orange-200 pt-2">
          <span>
            <span className="block text-sm font-bold text-slate-900 uppercase">Khách cần trả</span>
            <span className="text-[12px] text-slate-500">{list.length > 1 ? `Gộp ${list.length} mâm · đóng cả loạt sau khi thu` : 'Thu xong bàn tự trống, đơn chuyển Hoàn tất'}</span>
          </span>
          <span className="text-2xl font-bold text-orange-600 tabular">{dong(total)}</span>
        </p>
      </section>

      <PaymentMethodFields
        method={method}
        total={total}
        cashPart={cashPart}
        bankPart={bankPart}
        qr={qr}
        cashText={cashText}
        bankText={bankText}
        givenText={givenText}
        mixedError={method === 'mixed' && (cashText !== '' || bankText !== '') ? draft.error : null}
        onMethod={chonPhuongThuc}
        onCashText={goTienMat}
        onBankText={goChuyenKhoan}
        onGivenText={setGivenText}
        debtRest={debtRest}
        debtPart={debtPart}
        onDebtRest={doiGhiNoPhanConLai}
      />
      {debtPart > 0 && (
        <DebtCustomerPicker
          customers={debtCustomers.list}
          loading={debtCustomers.loading}
          error={debtCustomers.error}
          value={debtChoice}
          onChange={setDebtChoice}
          onRetry={taiKhachNo}
        />
      )}
    </Khung>
  )
}

/**
 * Cột phải của chế độ "Ghép bàn trống" (Bố cục B): danh sách bàn trống đã chọn + nút ghép thành một mâm.
 * `tables` đã lọc bỏ bàn vừa có khách (effectivePickedTables) nên không gửi bàn đã bị chiếm lên server.
 */
export function FreeMergePanel({ tables, busy, onCreate, onExit }: {
  tables: { id: string; table_number: string }[]
  busy: boolean
  onCreate: () => void
  onExit: () => void
}) {
  return (
    <Khung icon={<Layers />} tieuDe="Ghép bàn trống thành một mâm" closeLabel="Đóng ghép bàn" ariaLabel="Ghép bàn trống" nonModal onDismiss={onExit}>
      <div className="space-y-3">
        {tables.length === 0 ? (
          <p className="text-sm text-muted">Bấm các bàn trống trên sơ đồ để chọn.</p>
        ) : (
          <ul className="flex flex-wrap gap-1.5" aria-label="Bàn đã chọn">
            {tables.map((t) => (
              <li key={t.id} className="rounded-md bg-orange-100 px-2 py-1 text-sm font-semibold text-orange-800">{t.table_number}</li>
            ))}
          </ul>
        )}
        <p className="text-[13px] text-muted tabular">{`Đã chọn ${tables.length} bàn${tables.length < 2 ? ' · cần ít nhất 2 bàn để ghép' : ''}`}</p>
        <Button variant="primary" size="touch" icon={<Layers />} onClick={onCreate} disabled={busy || tables.length < 2} className="w-full">
          Ghép thành một mâm
        </Button>
        <Button variant="ghost" onClick={onExit} className="w-full">Thoát ghép bàn</Button>
      </div>
    </Khung>
  )
}

/**
 * Khung cột phải, đầu nền tối như bản Stitch. Từ xl: cột 400px cạnh Timeline (X đưa về Việc cần xử lý).
 * Dưới xl: sheet đáy có nền mờ. Tổng + nút thu ở footer đứng yên, phần món cuộn.
 */
function Khung({ icon, tieuDe, badge, moTa, lead, right, headerExtra, top, footer, onDismiss, closeLabel = 'Đóng bill', ariaLabel = 'Bill', nonModal = false, children }: {
  icon?: ReactNode
  tieuDe: string
  badge?: ReactNode
  /** Chuỗi: một dòng, dài thì cắt đuôi. Phần tử: nơi dùng tự lo kiểu chữ và chiều cao. */
  moTa?: ReactNode
  lead?: ReactNode
  right?: ReactNode
  headerExtra?: ReactNode
  top?: ReactNode
  footer?: ReactNode
  onDismiss: () => void
  closeLabel?: string
  ariaLabel?: string
  /** Dưới xl: không nền mờ chặn màn, sheet thấp gọn — lưới phía trên vẫn bấm được (chỉ bảng Ghép bàn trống). */
  nonModal?: boolean
  children: ReactNode
}) {
  return (
    <>
      {!nonModal && <button type="button" aria-label={closeLabel} onClick={onDismiss} className="fixed inset-0 z-30 bg-foreground/40 xl:hidden" />}
      <aside
        aria-label={ariaLabel}
        className={cn(
          'fixed inset-x-0 bottom-0 z-40 flex flex-col overflow-hidden rounded-t-2xl bg-white shadow-modal',
          nonModal ? 'max-h-[45dvh] border-t border-slate-200 xl:border-t-0' : 'max-h-[88dvh]',
          'xl:static xl:max-h-none xl:w-[400px] xl:shrink-0 xl:rounded-none xl:border-l xl:border-slate-200 xl:shadow-none',
        )}
      >
        <header className="shrink-0 bg-slate-900 px-3 py-3 text-white">
          <div className="flex items-start gap-2.5">
            {lead}
            {icon && !lead ? <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-orange-600 text-white [&>svg]:size-5" aria-hidden>{icon}</span> : null}
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="truncate text-base font-bold text-white">{tieuDe}</h2>
                {badge}
              </div>
              {typeof moTa === 'string' ? <p className="mt-0.5 truncate text-[13px] text-slate-300">{moTa}</p> : moTa}
            </div>
            {right}
            <IconButton icon={<X />} label={closeLabel} onClick={onDismiss} className="shrink-0 text-slate-300 hover:bg-white/10 hover:text-white" />
          </div>
          {headerExtra}
        </header>
        {top}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-white px-4 py-3">{children}</div>
        {footer ? (
          <footer className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</footer>
        ) : null}
      </aside>
    </>
  )
}
