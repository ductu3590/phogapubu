// Nội dung một ô bàn trên lưới "Sơ đồ" của POS + hành động khi bấm ô. Hàm thuần, không đọc đồng hồ.

import type { TableVisualState } from '@/components/ui/status'
import { clockHHmm, seatedLabel, type GridContext } from '@/lib/pos-floor-grid'
import { sessionGuest, toGuest, type Guest } from '@/lib/session-guest'
import { sessionNote } from '@/lib/session-info'
import { pendingCount, tableVisualState } from '@/lib/table-status'
import type { TrayAssignment } from '@/lib/tray-colors'

export type GridTileView = {
  visual: TableVisualState
  money: number | null
  seated: string | null
  trayIndex: number | null
  pending: number
  /** Giờ khách đặt đến, chỉ ở bàn chưa có phiên. */
  heldAt: string | null
  /** Khách đặt sắp đến (bàn chưa có phiên) hoặc khách đặt đã ngồi vào bàn. */
  guest: Guest | null
  /** Ghi chú của phiên đang mở. */
  note: string | null
  calling: boolean
}

export function gridTileView(
  tableId: string,
  ctx: GridContext & { trays: Map<string, TrayAssignment>; callingSessionIds: Set<string>; now: number },
): GridTileView {
  const session = ctx.sessionByTable.get(tableId)
  const booked = session ? undefined : ctx.bookedByTable.get(tableId)
  const visual = tableVisualState(session, { prearrivalReserved: booked !== undefined })
  // Mâm nhiều bàn: mọi bàn cùng trỏ về một phiên nên cùng tiền / giờ / số mâm.
  return {
    visual,
    money: session ? session.total : null,
    seated: session ? seatedLabel(session.opened_at, ctx.now) : null,
    trayIndex: session ? (ctx.trays.get(session.session_id)?.index ?? null) : null,
    pending: pendingCount(session),
    heldAt: booked ? clockHHmm(booked.arrivalAt) : null,
    guest: session ? sessionGuest(session) : toGuest(booked?.customerName, booked?.partySize),
    note: sessionNote(session),
    calling: !!session && ctx.callingSessionIds.has(session.session_id),
  }
}

export type GridTileAction =
  | { kind: 'session'; sessionId: string; additive: boolean }
  | { kind: 'order-free'; tableId: string }
  | { kind: 'pick-free'; tableId: string; enterFreeMerge: boolean }
  | { kind: 'reservation'; reservationId: string }
  | { kind: 'reservation-pick'; tableId: string }
  | { kind: 'none' }

/** Bấm một ô trên Sơ đồ thì làm gì (floor-grid.tsx gọi, mọi kiểu vẽ dùng chung): chế độ chọn bàn cho booking tách hẳn chọn/gộp bill. */
export function gridTileAction(
  tableId: string,
  input: { ctx: GridContext; mode: 'normal' | 'reservation'; mergeMode: boolean; freeMerge: boolean; modifier: boolean; reservationBlocked: boolean },
): GridTileAction {
  const session = input.ctx.sessionByTable.get(tableId)
  if (input.mode === 'reservation') {
    if (session || input.reservationBlocked) return { kind: 'none' }
    return { kind: 'reservation-pick', tableId }
  }
  // Đang ghép bàn trống: chỉ bàn trống (không giữ chỗ) chọn được; bàn có phiên / đang giữ không làm gì.
  if (input.freeMerge) {
    if (session || input.ctx.heldByTable.has(tableId)) return { kind: 'none' }
    return { kind: 'pick-free', tableId, enterFreeMerge: false }
  }
  if (session) return { kind: 'session', sessionId: session.session_id, additive: input.modifier || input.mergeMode }
  // Đang gộp bill: mâm chỉ gộp phiên đang mở, bấm bàn trống (kể cả bàn đang giữ) không làm gì.
  if (input.mergeMode) return { kind: 'none' }
  // Ô tô màu "Đã đặt" thì luôn ra khung khách đặt, dù còn bao lâu: hai ô cùng màu không được bấm ra hai thứ khác nhau.
  // Muốn nhận khách lẻ trước giờ hẹn thì bấm "Mở bàn cho khách khác" trong khung đó (walkInTableIds).
  const booked = input.ctx.heldByTable.get(tableId) ?? input.ctx.bookedByTable.get(tableId)
  if (booked) return { kind: 'reservation', reservationId: booked.reservationId }
  // Bàn trống: bấm thường = mở hộp gọi món; Ctrl/Cmd+bấm = vào chế độ Ghép bàn trống với bàn này.
  if (input.modifier) return { kind: 'pick-free', tableId, enterFreeMerge: true }
  return { kind: 'order-free', tableId }
}

/** Bàn của khách đặt này còn nhận được khách lẻ: chưa ai ngồi, chưa vào khung giữ 60 phút, không có khách đặt nào đến sớm hơn. */
export function walkInTableIds(reservation: { reservationId: string; tableIds: string[] }, ctx: GridContext): string[] {
  return reservation.tableIds.filter((id) =>
    !ctx.sessionByTable.has(id) && !ctx.heldByTable.has(id) && ctx.bookedByTable.get(id)?.reservationId === reservation.reservationId)
}
