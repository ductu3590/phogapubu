// T-009: nút Chọn món / Sửa món theo trạng thái đặt bàn, món hiện như bill, lỗi trong hộp.
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ReservationPreorderRow } from '@/lib/actions/reservation-preorders'
import type { ReservationRow, ReservationStatus } from '@/lib/actions/reservations'
import { buildWorkQueue, type WorkItem } from '@/lib/pos-work-queue'
import { activePreorder, snapshotToDraft } from '@/lib/reservation-preorder-draft'
import ManualOrderSheet, { PreorderSheetFooter, type PosMenuCategory } from './manual-order-sheet'
import ReservationDetail from './reservation-detail'
import WorkQueue, { ReservationCard } from './work-queue'

const now = new Date('2026-12-25T10:00:00Z').getTime()
const reservation = (status: ReservationStatus = 'confirmed') => ({
  reservationId: 'r1', storeId: 's1', status, customerName: 'Anh Nam', customerPhone: '0900000000', partySize: 4,
  arrivalAt: '2026-12-25T10:10:00Z', note: null, requestedArrivalAt: null, requestedPartySize: null, changeNote: null,
  createdAt: '2026-12-24T10:00:00Z', updatedAt: '2026-12-24T10:00:00Z', tableIds: ['t1'], tableNumbers: ['Bàn 4'],
  suggestedTableCount: 1, planningHoldMinutes: 120, sessionId: null, sessionClosed: false, already: false,
  reminderSnoozedUntil: null, reminderSnoozedBy: null,
}) as ReservationRow

const preorder = (over: Partial<ReservationPreorderRow> = {}): ReservationPreorderRow => ({
  orderId: 'o1', reservationId: 'r1', customerName: 'Anh Nam', customerPhone: '0900000000', partySize: 4,
  arrivalAt: '2026-12-25T10:10:00Z', reservationStatus: 'confirmed', orderStatus: 'pending', revision: 1,
  releasedRevision: 0, needsPrint: false, needsReview: true, wasteReviewRequired: false, totalAmount: 555000,
  currentSnapshot: { revision: 1, total_amount: 555000, note: 'Sinh nhật', items: [
    { menu_item_id: 'm1', name: 'Lẩu gà', price: 250000, quantity: 2, note: 'ít cay', toppings: [{ id: 'tp', name: 'Rau thêm', price: 20000 }] },
  ] },
  releasedSnapshot: null, tableNumbers: [], createdAt: '2026-12-24T10:00:00Z', ...over,
})

const detail = (status: ReservationStatus, row?: ReservationPreorderRow) => renderToStaticMarkup(
  <ReservationDetail reservation={reservation(status)} bar={undefined} preorder={row} busy={false} canSnooze={false}
    onClose={vi.fn()} onConfirm={vi.fn()} onArrive={vi.fn()} onSnooze={vi.fn()} onNoShow={vi.fn()} onCancel={vi.fn()}
    onPrintPreorder={async () => ({ ok: true })} onPickFood={vi.fn()} tableActionBlocked={{ resMove: null, resSwap: null }} />,
)

describe('Khung đặt bàn', () => {
  it('đã xác nhận, chưa có món: nút Chọn món cạnh Khách đã đến', () => {
    const html = detail('confirmed')
    expect(html).toContain('Chọn món')
    expect(html).toContain('Khách đã đến')
    expect(html).not.toContain('Thêm / sửa món')
  })

  it('có món: hiện như bill, thành tiền gồm topping, Tạm tính lấy totalAmount của server', () => {
    const html = detail('confirmed', preorder())
    for (const text of ['Lẩu gà', '+ Rau thêm', 'Ghi chú: ít cay', '540.000đ', 'Tạm tính', '555.000đ', 'Thêm / sửa món', 'Duyệt &amp; in 2 liên']) expect(html).toContain(text)
    expect(html).not.toContain('Chọn món')
  })

  it('khách còn lâu mới đến: có nút mở từng bàn cho khách khác kèm giờ hẹn; không còn bàn nào thì ẩn', () => {
    const r = reservation('confirmed')
    const html = (walkInTables: { id: string; number: string }[]) => renderToStaticMarkup(
      <ReservationDetail reservation={r} bar={undefined} preorder={undefined} busy={false} canSnooze={false}
        onClose={vi.fn()} onConfirm={vi.fn()} onArrive={vi.fn()} onSnooze={vi.fn()} onNoShow={vi.fn()} onCancel={vi.fn()}
        tableActionBlocked={{ resMove: null, resSwap: null }} walkInTables={walkInTables} onWalkIn={vi.fn()} />,
    )
    const two = html([{ id: 't1', number: 'S21' }, { id: 't2', number: 'S22' }])
    for (const text of ['Mở S21 cho khách khác', 'Mở S22 cho khách khác', 'đến lúc 17:10']) expect(two).toContain(text)
    expect(html([])).not.toContain('cho khách khác')
  })

  it('sửa sau khi đã in → phiếu điều chỉnh', () => {
    expect(detail('confirmed', preorder({ revision: 2, releasedRevision: 1 }))).toContain('in phiếu điều chỉnh')
  })

  it.each(['pending', 'change_requested', 'arrived'] as ReservationStatus[])('%s: không có nút chọn / sửa món', (status) => {
    expect(detail(status)).not.toContain('Chọn món')
    expect(detail(status, preorder())).not.toContain('Thêm / sửa món')
  })

  // Đã in → bỏ hết → hàng chờ còn dòng đã huỷ (chờ đối soát), xếp TRƯỚC dòng mới.
  const cancelled = preorder({ orderId: 'cu', orderStatus: 'cancelled', wasteReviewRequired: true, revision: 3 })
  it('chỉ còn đơn đã huỷ → coi như chưa có món (Chọn món, expected_revision 0)', () => {
    const row = activePreorder([cancelled], 'r1')
    expect(row?.revision ?? 0).toBe(0)
    const html = detail('confirmed', row)
    expect(html).toContain('Chọn món')
    expect(html).not.toContain('Lẩu gà')
  })
  it('có cả đơn huỷ và đơn sống → lấy đơn sống', () => {
    expect(activePreorder([cancelled, preorder({ orderId: 'moi' })], 'r1')?.orderId).toBe('moi')
  })
})

describe('Thẻ đặt bàn ở Việc cần xử lý', () => {
  const handlers = (canPick = true) => ({
    onOpenSession: vi.fn(), onOpenReservation: vi.fn(), onConfirmOrder: vi.fn(), onRejectOrder: vi.fn(), onDecideVoid: vi.fn(),
    onResolveRequest: vi.fn(), onConfirmReservation: vi.fn(), onArriveReservation: vi.fn(),
    onSnoozeReservation: vi.fn(), onResolveCustomerCall: vi.fn(), onPickReservationFood: canPick ? vi.fn() : undefined,
  })
  const collapsed = (status: ReservationStatus, dishCount = 0) => {
    const r = reservation(status)
    const items = buildWorkQueue({ sessions: [], requests: [], reservations: [r], reservationBars: new Map(), customerCalls: [], now })
    return renderToStaticMarkup(
      <WorkQueue items={items} filter="all" onFilter={vi.fn()} now={now} reservationsEnabled sessionsById={new Map()}
        requestsById={new Map()} reservationsById={new Map([['r1', r]])} customerCallsById={new Map()} trayColors={new Map()}
        reminderIds={new Set()} preorderCounts={new Map([['r1', dishCount]])} busy={false} requestBusyId={null} requestError={null}
        handlers={handlers()} />,
    )
  }
  const card = (status: ReservationStatus, hasFood = false, canPick = true) => {
    const r = reservation(status)
    const [item] = buildWorkQueue({ sessions: [], requests: [], reservations: [r], reservationBars: new Map(), customerCalls: [], now })
    return renderToStaticMarkup(
      <ReservationCard item={item as Extract<WorkItem, { kind: 'reservation' }>} reservation={r} dishCount={hasFood ? 2 : 0}
        snoozable busy={false} handlers={handlers(canPick)} defaultOpen
        call={{ taskId: 'c1', reservationId: 'r1', customerName: 'Anh Nam', customerPhone: '0900000000', partySize: 4, arrivalAt: r.arrivalAt, dueAt: r.arrivalAt, createdAt: r.createdAt }} />,
    )
  }
  it('lúc đầu gọn: giờ, tên, bàn, số món và một nút; phần còn lại giấu', () => {
    const html = collapsed('confirmed', 3)
    for (const text of ['17:10', 'Anh Nam', '4 khách', 'Bàn 4', 'Còn 10 phút', '3 món', 'Khách đã đến', 'aria-expanded="false"']) expect(html).toContain(text)
    for (const text of ['Sửa món', 'Chi tiết', 'Hoãn nhắc']) expect(html).not.toContain(text)
    expect(collapsed('confirmed')).toContain('chưa chọn món')
    expect(collapsed('pending')).toContain('Xác nhận')
  })
  it('mở ra: gọi nhắc, chi tiết, hoãn nhắc', () => {
    for (const text of ['Gọi nhắc khách', '0900000000', 'Đã gọi', 'Không gọi được', 'Chi tiết', '+10 phút']) expect(card('confirmed')).toContain(text)
  })
  it('confirmed: Chọn món; đã có món: Sửa món', () => {
    expect(card('confirmed')).toContain('Chọn món')
    expect(card('confirmed', true)).toContain('Sửa món')
  })
  it('chưa xác nhận hoặc quán trả trước: không có nút', () => {
    expect(card('pending')).toContain('Chi tiết')
    expect(card('pending')).not.toContain('Chọn món')
    expect(card('confirmed', false, false)).not.toContain('Chọn món')
  })
})

describe('Hộp chọn món ở chế độ đặt bàn', () => {
  const categories: PosMenuCategory[] = [{ id: 'c1', name: 'Lẩu', items: [
    { id: 'm1', name: 'Lẩu gà', price: 250000, variants: [], hasVariantGroup: false, toppings: [{ id: 'tp', name: 'Rau thêm', price: 20000 }] },
  ] }]
  const sheet = (menu: PosMenuCategory[]) => renderToStaticMarkup(
    <ManualOrderSheet tableNumber="Bàn 4" title="Chọn món · Anh Nam · Bàn 4" categories={menu} busy={false} onClose={vi.fn()}
      preorder={{ initialLines: snapshotToDraft(preorder().currentSnapshot.items, menu), initialNote: 'Sinh nhật', onSave: async () => ({ ok: true }), onClear: async () => ({ ok: true }) }} />,
  )

  it('tiêu đề, mô tả, nạp sẵn món + ghi chú', () => {
    const html = sheet(categories)
    for (const text of ['Chọn món · Anh Nam · Bàn 4', 'Món tính vào bill khi khách đến.', '+ Rau thêm', 'Ghi chú: ít cay', 'Ghi chú chung', 'Sinh nhật', 'Lưu, không in', 'Lưu &amp; in 2 liên']) expect(html).toContain(text)
    expect(html).not.toContain('không gửi thông báo bếp')
    expect(html).not.toContain('Tạm hết')
  })

  it('món không còn trong menu: đánh dấu Tạm hết, nói rõ tên, khoá lưu', () => {
    const html = sheet([])
    expect(html).toContain('Tạm hết: Lẩu gà.')
    expect(html).toContain('Bỏ dòng')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Lưu, không in/)
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Lưu &amp; in 2 liên/)
  })

  it('lỗi của server hiện ngay trong chân hộp, món nháp còn nguyên', () => {
    const html = renderToStaticMarkup(<PreorderSheetFooter total={540000} error="Món đặt trước vừa được thay đổi, vui lòng tải lại"
      unavailableNames={[]} action={{ kind: 'save', disabled: false }} pressed={null} busy={false} onPress={vi.fn()} />)
    expect(html).toContain('role="alert"')
    expect(html).toContain('Món đặt trước vừa được thay đổi, vui lòng tải lại')
  })
})

it('chân hộp đặt bàn: đang lưu & in thì nút đó quay, nút kia khoá; bỏ hết món chỉ còn một nút', () => {
  const footer = (props: Partial<Parameters<typeof PreorderSheetFooter>[0]>) => renderToStaticMarkup(
    <PreorderSheetFooter total={0} error={null} unavailableNames={[]} action={{ kind: 'save', disabled: false }} pressed={null} busy={false} onPress={vi.fn()} {...props} />)
  const saving = footer({ pressed: 'print', busy: true })
  expect(saving).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Lưu, không in/)
  expect(saving).toMatch(/<button[^>]*aria-busy="true"[^>]*>(?:(?!<\/button>).)*Lưu &amp; in 2 liên/)
  const clear = footer({ action: { kind: 'clear', disabled: false } })
  expect(clear).toContain('Bỏ hết món')
  expect(clear.match(/<button/g)).toHaveLength(1)
})

// Khung đặt bàn và hộp Chọn món là anh em trong PosClient, mở CÙNG lúc cho cùng một đặt bàn: trùng key thì React nhân bản khung.
it('hộp Chọn món không dùng chung key với khung đặt bàn', () => {
  const source = readFileSync(new URL('./pos-client.tsx', import.meta.url), 'utf8')
  expect(source).toContain('key={selectedReservation.reservationId}')
  expect(source).toContain('key={`food:${foodPick.reservation.reservationId}`}')
  expect(source).not.toContain('key={foodPick.reservation.reservationId}')
})
