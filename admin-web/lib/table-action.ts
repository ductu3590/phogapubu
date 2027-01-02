// Luật của các thao tác bàn trên POS: chuyển / thêm / nhập bàn đang có khách, chuyển / đổi bàn của khách đặt chưa đến.
// Một thao tác = chọn ô có hình → bấm bàn trên Sơ đồ → xem lại → xác nhận. Ở đây chỉ tính: bàn nào bấm được, bấm vào là
// chọn cái gì, và câu chữ của bước xem lại. Hàm thuần, không đọc đồng hồ. Server vẫn kiểm lại mọi luật.

import type { ReservationRow } from '@/lib/actions/reservations'
import type { OpenTableSession } from '@/lib/actions/table-session'
import { clock, vnDayStart } from '@/lib/pos-timeline'
import { sessionGuest } from '@/lib/session-guest'
import { PREARRIVAL_HOLD_MINUTES } from '@/lib/staff-reserved-tables'
import { keepsTable, laterReservationDialog, moveTargets } from '@/lib/table-move'

export type SessionActionKind = 'move' | 'add' | 'join'
export type ReservationActionKind = 'resMove' | 'resSwap'
export type TableActionKind = SessionActionKind | ReservationActionKind

export type TableAction = {
  kind: TableActionKind
  /** Phiên (move / add / join) hoặc đặt bàn (resMove / resSwap). */
  sourceId: string
  /** Chuyển bàn khi khách giữ nhiều bàn: bàn cần đổi; null = cả mâm dồn về một bàn. */
  fromTableId: string | null
  /** Cái đã chọn: bàn (move / add / resMove), phiên (join) hoặc đặt bàn (resSwap); LOST_TARGET = vừa mất, phải chọn lại. */
  target: string | null
}

/** Bàn đã chọn vừa bị chiếm. Ghi hẳn vào lựa chọn để bàn đó trống lại cũng không tự được chọn lại dưới tay người bấm. */
export const LOST_TARGET = 'vua-mat'

export type TableActionData = {
  sessions: OpenTableSession[]
  reservations: ReservationRow[]
  tables: { id: string; table_number: string; area_id: string | null }[]
  now: number
  /** Đặt bàn đã in phiếu món đặt trước: đổi bàn xong phải nhắc in lại. */
  printedReservationIds?: ReadonlySet<string>
}

type Box = { label: string; kind: 'busy' | 'free' | 'booked'; caption: string }

/** Bước xem lại, chỉ có khi đã chọn được bàn đích. */
export type TableActionReview = {
  diagram: { left: Box; sign: 'arrow' | 'plus'; right: Box } | null
  /** Hai khách đổi bàn: mỗi khách một dòng từ → đến. */
  rows: { who: string; detail: string; from: string; to: string }[]
  facts: string[]
  warnings: string[]
  confirm: string
  done: string
  /** Gửi đi: bộ bàn mới của đặt bàn (resMove). */
  tableIds: string[]
}

export type TableActionView = {
  title: string
  subtitle: string
  /** Dải hướng dẫn phía trên sơ đồ. */
  hint: string
  /** Nhãn trên bàn đã chọn. */
  tag: string
  sourceTableIds: ReadonlySet<string>
  /** Bàn bấm được → những thứ chọn được khi bấm vào nó (đổi bàn khách đặt có thể có nhiều khách một bàn). */
  options: ReadonlyMap<string, string[]>
  /** Lựa chọn CÒN hiệu lực; bàn vừa bị chiếm thì về null và `problem` nói lý do. */
  target: string | null
  targetTableIds: ReadonlySet<string>
  /** Khách đang giữ nhiều bàn: chọn chuyển cả mâm hay một bàn. */
  scopes: { id: string | null; label: string }[]
  /** Bàn đã chọn có nhiều khách đặt trong ngày: chọn đổi với ai. */
  choices: { id: string; label: string }[]
  problem: string | null
  /** Bàn / lượt đặt đang thao tác không còn nữa → chỉ còn thoát. */
  sourceGone: boolean
  review: TableActionReview | null
}

const MIN = 60_000
const dong = (n: number) => n.toLocaleString('vi-VN') + 'đ'
const at = (iso: string) => new Date(iso).getTime()
const joinNames = (names: string[]) => names.join(', ')

const TAG: Record<TableActionKind, string> = {
  move: 'Chuyển tới đây', add: 'Thêm bàn này', join: 'Nhập vào đây', resMove: 'Chuyển tới đây', resSwap: 'Đổi với bàn này',
}

/** Khung giữ bàn của đặt bàn `a` (giờ đến − 60' tới hết giờ giữ) có chạm khung của `b` không. Khớp assign_reservation_tables (mig 078a + 109). */
function holdsOverlap(a: ReservationRow, b: ReservationRow): boolean {
  const start = (r: ReservationRow) => at(r.arrivalAt) - PREARRIVAL_HOLD_MINUTES * MIN
  const end = (r: ReservationRow) => at(r.arrivalAt) + r.planningHoldMinutes * MIN
  return start(a) < end(b) && end(a) > start(b)
}

/** `r` ngồi được vào các bàn này không, bỏ qua những đặt bàn trong `except` (chính nó, và khách đang đổi với nó). */
function fits(r: ReservationRow, tableIds: string[], data: TableActionData, occupied: ReadonlySet<string>, except: string[]): boolean {
  // Khách đang ngồi chỉ vướng khi đã vào khung giữ (mig 109): khách ăn trưa không chặn khách đặt buổi tối.
  if (at(r.arrivalAt) - PREARRIVAL_HOLD_MINUTES * MIN <= data.now && tableIds.some((id) => occupied.has(id))) return false
  return !data.reservations.some((o) =>
    !except.includes(o.reservationId) && keepsTable(o) && holdsOverlap(r, o) && o.tableIds.some((id) => tableIds.includes(id)))
}

const occupiedTables = (data: TableActionData) =>
  new Set(data.sessions.filter((s) => s.status === 'open').flatMap((s) => s.tables.map((t) => t.id)))

/** Chỉ đổi bàn được khi khách đã xác nhận, chưa đến, hẹn hôm nay và không có yêu cầu điều chỉnh đang chờ. */
export function reservationCanMove(r: ReservationRow, now: number): boolean {
  const day = vnDayStart(now)
  return r.status === 'confirmed' && r.sessionId === null && r.tableIds.length > 0 && at(r.arrivalAt) >= day && at(r.arrivalAt) < day + 24 * 60 * MIN
}

const sameTables = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id))

function findOptions(action: Pick<TableAction, 'kind' | 'sourceId'>, data: TableActionData): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const occupied = occupiedTables(data)
  switch (action.kind) {
    case 'move':
    case 'add':
      for (const t of moveTargets(data.tables.filter((t) => !occupied.has(t.id)), data.reservations, data.now)) out.set(t.id, [t.id])
      return out
    case 'join':
      for (const s of data.sessions) {
        if (s.status === 'open' && s.session_id !== action.sourceId) for (const t of s.tables) out.set(t.id, [s.session_id])
      }
      return out
    case 'resMove': {
      const source = data.reservations.find((r) => r.reservationId === action.sourceId)
      if (!source) return out
      for (const t of data.tables) {
        if (!source.tableIds.includes(t.id) && fits(source, [t.id], data, occupied, [source.reservationId])) out.set(t.id, [t.id])
      }
      return out
    }
    case 'resSwap': {
      const source = data.reservations.find((r) => r.reservationId === action.sourceId)
      if (!source) return out
      const others = data.reservations
        .filter((o) => {
          const pair = [source.reservationId, o.reservationId]
          return o.reservationId !== source.reservationId && reservationCanMove(o, data.now)
            && at(o.arrivalAt) + o.planningHoldMinutes * MIN > data.now
            && !sameTables(o.tableIds, source.tableIds)
            && fits(source, o.tableIds, data, occupied, pair) && fits(o, source.tableIds, data, occupied, pair)
        })
        .sort((a, b) => at(a.arrivalAt) - at(b.arrivalAt))
      for (const o of others) for (const id of o.tableIds) out.set(id, [...(out.get(id) ?? []), o.reservationId])
      return out
    }
  }
}

/** Vì sao chưa bấm được ô thao tác này; null = bấm được. */
export function actionBlocked(kind: TableActionKind, sourceId: string, data: TableActionData): string | null {
  if (kind === 'resMove' || kind === 'resSwap') {
    const r = data.reservations.find((x) => x.reservationId === sourceId)
    if (r?.status === 'change_requested') return 'Xử lý điều chỉnh trước'
  }
  if (findOptions({ kind, sourceId }, data).size > 0) return null
  return kind === 'join' ? 'Không có bàn khác' : kind === 'resSwap' ? 'Chưa có khách đổi được' : 'Hết bàn trống'
}

const GONE: Omit<TableActionView, 'title' | 'tag'> = {
  subtitle: '', hint: '', sourceTableIds: new Set(), options: new Map(), target: null, targetTableIds: new Set(),
  scopes: [], choices: [], problem: null, sourceGone: true, review: null,
}

/** Chọn lại khi bấm một bàn: giữ nguyên nếu bàn đó đang được chọn, không thì lấy lựa chọn đầu tiên. */
export function pickTable(action: TableAction, view: TableActionView, tableId: string): TableAction {
  const found = view.options.get(tableId)
  if (!found || (view.target !== null && found.includes(view.target))) return action
  return { ...action, target: found[0] }
}

export function tableActionView(action: TableAction, data: TableActionData): TableActionView {
  return action.kind === 'resMove' || action.kind === 'resSwap' ? reservationView(action, data) : sessionView(action, data)
}

const nameOf = (data: TableActionData) => {
  const names = new Map(data.tables.map((t) => [t.id, t.table_number]))
  return (id: string) => names.get(id) ?? 'bàn'
}

function laterWarning(tableId: string, data: TableActionData): string[] {
  const target = moveTargets(data.tables.filter((t) => t.id === tableId), data.reservations, data.now)[0]
  if (!target?.laterReservationAt) return []
  const { title, description } = laterReservationDialog(target.table_number, target.laterReservationAt)
  return [`${title}. ${description}`]
}

/** Khách đặt sẽ vào bàn đang có người ngồi (còn hơn 60 phút nữa mới tới khung giữ). */
function occupiedWarning(r: ReservationRow, tableIds: string[], data: TableActionData): string[] {
  const occupied = occupiedTables(data)
  const busy = tableIds.filter((id) => occupied.has(id)).map(nameOf(data))
  return busy.length > 0 ? [`${joinNames(busy)} đang có khách ngồi. ${r.customerName} đến lúc ${clock(at(r.arrivalAt))}, nhớ xếp bàn trước giờ đó.`] : []
}

const LOST = 'Bàn vừa chọn không còn dùng được. Hãy chọn bàn khác.'

function sessionView(action: TableAction, data: TableActionData): TableActionView {
  const s = data.sessions.find((x) => x.session_id === action.sourceId && x.status === 'open')
  const from = action.fromTableId === null ? null : s?.tables.find((t) => t.id === action.fromTableId) ?? null
  if (!s || (action.fromTableId !== null && !from)) {
    return { ...GONE, title: 'Bàn đã thay đổi', tag: TAG[action.kind], problem: 'Bàn này vừa được đóng hoặc đổi ở máy khác.' }
  }

  const options = findOptions(action, data)
  const valid = action.target !== null && [...options.values()].some((ids) => ids.includes(action.target!))
  const target = valid ? action.target : null
  const name = nameOf(data)
  const guest = sessionGuest(s)
  const who = guest?.name ?? 'Khách'
  const tray = s.tables.length > 1
  const moving = from ? from.table_number : s.table_number
  const base = {
    subtitle: [guest?.name, guest?.count ? `${guest.count} khách` : null, dong(s.total)].filter(Boolean).join(' · '),
    tag: TAG[action.kind],
    options, target, choices: [],
    problem: action.target !== null && !valid ? LOST : null,
    sourceGone: false,
  }

  if (action.kind === 'join') {
    const t = data.sessions.find((x) => x.session_id === target) ?? null
    const discounted = !!s.bill_discount_type || !!t?.bill_discount_type
    return {
      ...base,
      title: `Nhập ${s.table_number} vào bàn khác`,
      hint: `Nhập ${s.table_number}: bấm bàn đang có khách muốn nhập vào`,
      sourceTableIds: new Set(s.tables.map((x) => x.id)),
      targetTableIds: new Set(t?.tables.map((x) => x.id)),
      scopes: [],
      review: t && {
        diagram: {
          left: { label: s.table_number, kind: 'busy', caption: dong(s.total) }, sign: 'arrow',
          right: { label: t.table_number, kind: 'busy', caption: dong(t.total) },
        },
        rows: [],
        facts: [
          discounted ? 'Chung một hoá đơn, tổng tính lại sau khi nhập' : `Chung một hoá đơn ${dong(s.total + t.total)}`,
          `Khách vẫn ngồi ${s.table_number} và ${t.table_number}`,
        ],
        warnings: s.bill_discount_type ? [`Giảm giá của ${s.table_number} sẽ bị bỏ. Cần thì đặt lại ở ${t.table_number}.`] : [],
        confirm: `Nhập ${s.table_number} vào ${t.table_number}`,
        done: `Đã nhập ${s.table_number} vào ${t.table_number}`,
        tableIds: [],
      },
    }
  }

  const to = target === null ? '' : name(target)
  if (action.kind === 'add') {
    return {
      ...base,
      title: `Thêm bàn cho ${s.table_number}`,
      hint: `Thêm bàn cho ${s.table_number}: bấm bàn trống có viền cam`,
      sourceTableIds: new Set(s.tables.map((x) => x.id)),
      targetTableIds: new Set(target === null ? [] : [target]),
      scopes: [],
      review: target === null ? null : {
        diagram: {
          left: { label: s.table_number, kind: 'busy', caption: 'đang ngồi' }, sign: 'plus',
          right: { label: to, kind: 'busy', caption: 'thêm vào' },
        },
        rows: [],
        facts: [`${who} ngồi ${joinNames([...s.tables.map((x) => x.table_number), to])}`, `Vẫn chung một hoá đơn ${dong(s.total)}`],
        warnings: laterWarning(target, data),
        confirm: `Thêm ${to} vào ${s.table_number}`,
        done: `Đã thêm ${to} vào ${s.table_number}`,
        tableIds: [],
      },
    }
  }

  const whole = tray && !from
  const staying = from ? s.tables.filter((t) => t.id !== from.id).map((t) => t.table_number) : []
  return {
    ...base,
    title: `Chuyển bàn ${moving}`,
    hint: `Chuyển ${moving}: bấm một bàn trống có viền cam`,
    sourceTableIds: new Set(from ? [from.id] : s.tables.map((x) => x.id)),
    targetTableIds: new Set(target === null ? [] : [target]),
    scopes: tray ? [{ id: null, label: 'Cả mâm' }, ...s.tables.map((t) => ({ id: t.id, label: `Chỉ ${t.table_number}` }))] : [],
    review: target === null ? null : {
      diagram: {
        left: { label: moving, kind: 'free', caption: 'thành bàn trống' }, sign: 'arrow',
        right: { label: to, kind: 'busy', caption: `${who} ngồi đây` },
      },
      rows: [],
      facts: [
        ...(whole ? [`${moving} dồn về một bàn ${to}`] : []),
        ...(staying.length > 0 ? [`${who} ngồi ${joinNames([...staying, to])}, vẫn chung hoá đơn`] : [`Món và hoá đơn ${dong(s.total)} đi theo khách`]),
      ],
      warnings: laterWarning(target, data),
      confirm: whole ? `Chuyển cả mâm sang ${to}` : `Chuyển ${moving} sang ${to}`,
      done: `Đã chuyển ${moving} → ${to}`,
      tableIds: [],
    },
  }
}

function reservationView(action: TableAction, data: TableActionData): TableActionView {
  const r = data.reservations.find((x) => x.reservationId === action.sourceId)
  if (!r || !reservationCanMove(r, data.now) || (action.fromTableId !== null && !r.tableIds.includes(action.fromTableId))) {
    return { ...GONE, title: 'Đặt bàn đã thay đổi', tag: TAG[action.kind], problem: 'Lượt đặt này vừa được nhận khách, huỷ hoặc đổi ở máy khác.' }
  }

  const options = findOptions(action, data)
  const valid = action.target !== null && [...options.values()].some((ids) => ids.includes(action.target!))
  const target = valid ? action.target : null
  const name = nameOf(data)
  const names = (ids: string[]) => joinNames(ids.map(name))
  const hour = (x: ReservationRow) => clock(at(x.arrivalAt))
  const printed = (x: ReservationRow) => data.printedReservationIds?.has(x.reservationId)
    ? [`Phiếu bếp của ${x.customerName} đã in với ${names(x.tableIds)}. Đổi xong nhớ in lại phiếu.`] : []
  const base = {
    subtitle: `Hẹn ${hour(r)} · ${r.partySize} khách`,
    tag: TAG[action.kind],
    options, target,
    sourceGone: false,
  }

  if (action.kind === 'resMove') {
    const moving = action.fromTableId === null ? r.tableIds : [action.fromTableId]
    const to = target === null ? '' : name(target)
    return {
      ...base,
      title: `Chuyển bàn cho ${r.customerName}`,
      hint: `Chuyển bàn cho ${r.customerName}: bấm một bàn có viền cam`,
      sourceTableIds: new Set(moving),
      targetTableIds: new Set(target === null ? [] : [target]),
      scopes: r.tableIds.length > 1 ? [{ id: null, label: 'Cả mâm' }, ...r.tableIds.map((id) => ({ id, label: `Chỉ ${name(id)}` }))] : [],
      choices: [],
      problem: action.target !== null && !valid ? LOST : null,
      review: target === null ? null : {
        diagram: {
          left: { label: names(moving), kind: 'free', caption: 'thành bàn trống' }, sign: 'arrow',
          right: { label: to, kind: 'booked', caption: `giữ cho ${r.customerName}` },
        },
        rows: [],
        facts: [
          ...(moving.length > 1 ? [`${names(moving)} dồn về một bàn ${to}`] : []),
          'Giờ hẹn và món đặt trước giữ nguyên',
        ],
        warnings: [...occupiedWarning(r, [target], data), ...printed(r)],
        confirm: `Chuyển ${r.customerName} sang ${to}`,
        done: `Đã chuyển ${r.customerName} → ${to}`,
        tableIds: [...r.tableIds.filter((id) => !moving.includes(id)), target],
      },
    }
  }

  const other = data.reservations.find((x) => x.reservationId === target) ?? null
  const choiceIds = other ? [...new Set(other.tableIds.flatMap((id) => options.get(id) ?? []))] : []
  const line = (x: ReservationRow, to: ReservationRow) => ({
    who: x.customerName, detail: `${hour(x)} · ${x.partySize} khách`, from: names(x.tableIds), to: names(to.tableIds),
  })
  return {
    ...base,
    title: 'Đổi bàn hai khách',
    hint: `Đổi bàn cho ${r.customerName}: bấm bàn của khách muốn đổi cùng`,
    sourceTableIds: new Set(r.tableIds),
    targetTableIds: new Set(other?.tableIds),
    scopes: [],
    choices: choiceIds.length > 1
      ? choiceIds.map((id) => data.reservations.find((x) => x.reservationId === id)!).map((x) => ({ id: x.reservationId, label: `${hour(x)} · ${x.customerName}` }))
      : [],
    problem: action.target !== null && !valid ? 'Khách vừa chọn không còn đổi được. Hãy chọn lại.' : null,
    review: other && {
      diagram: null,
      rows: [line(r, other), line(other, r)],
      facts: ['Giờ hẹn và món đặt trước giữ nguyên theo khách'],
      warnings: [...occupiedWarning(r, other.tableIds, data), ...occupiedWarning(other, r.tableIds, data), ...printed(r), ...printed(other)],
      confirm: 'Đổi bàn cho nhau',
      done: `Đã đổi: ${r.customerName} → ${names(other.tableIds)} · ${other.customerName} → ${names(r.tableIds)}`,
      tableIds: [],
    },
  }
}
