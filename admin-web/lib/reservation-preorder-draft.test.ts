import { describe, expect, it } from 'vitest'
import type { PosMenuCategory } from '@/app/admin/pos/manual-order-sheet'
import type { ReservationPreorderRow } from '@/lib/actions/reservation-preorders'
import {
  activePreorder, draftToItems, isDraftLineAvailable, preorderPrintKind, preorderSheetAction,
  snapshotLineTotal, snapshotToDraft, type PreorderSnapshotItem,
} from './reservation-preorder-draft'

const categories: PosMenuCategory[] = [{ id: 'c1', name: 'Món', items: [
  { id: 'lau', name: 'Lẩu gà', price: 260000, variants: [], hasVariantGroup: false, toppings: [{ id: 'rau', name: 'Rau thêm', price: 20000 }] },
  { id: 'bia', name: 'Bia', price: 0, hasVariantGroup: true, variants: [{ id: 'thap', name: 'Tháp', price: 150000 }], toppings: [] },
] }]
const lau: PreorderSnapshotItem = { menu_item_id: 'lau', name: 'Lẩu gà', price: 250000, quantity: 2, note: 'ít cay', variant_id: null, toppings: [{ id: 'rau', name: 'Rau thêm', price: 20000 }] }
const bia: PreorderSnapshotItem = { menu_item_id: 'bia', name: 'Bia (Tháp)', price: 150000, quantity: 1, note: null, variant_id: 'thap', variant_name: 'Tháp', toppings: [] }

describe('snapshotToDraft → draftToItems', () => {
  it('giữ nguyên lựa chọn, topping, ghi chú, số lượng qua vòng nạp → lưu', () => {
    expect(draftToItems(snapshotToDraft([lau, bia], categories))).toEqual([
      { menu_item_id: 'lau', quantity: 2, variant_id: null, topping_ids: ['rau'], note: 'ít cay' },
      { menu_item_id: 'bia', quantity: 1, variant_id: 'thap', topping_ids: [], note: null },
    ])
  })

  it('giá dòng nháp theo menu hiện tại, gồm topping; thành tiền snapshot cũng gồm topping', () => {
    expect(snapshotToDraft([lau], categories)[0].unitPrice).toBe(280000)
    expect(snapshotLineTotal(lau)).toBe(540000)
  })

  it.each([
    ['món không còn trong menu', { ...lau, menu_item_id: 'het' }],
    ['lựa chọn đã hết', { ...bia, variant_id: 'lon' }],
    ['món nay bắt buộc chọn lựa chọn', { ...bia, variant_id: null }],
    ['topping đã hết', { ...lau, toppings: [{ id: 'nam', name: 'Nấm', price: 30000 }] }],
  ])('%s → đánh dấu hết, giữ tên + giá lúc lưu', (_label, item) => {
    const [line] = snapshotToDraft([item], categories)
    expect(isDraftLineAvailable(line, categories)).toBe(false)
    expect(line.name).toBe(item.name)
    expect(line.unitPrice).toBe(item.price + (item.toppings ?? []).reduce((n, t) => n + t.price, 0))
  })
})

describe('preorderSheetAction', () => {
  const base = { hadItems: true, lineCount: 2, unavailableCount: 0, dirty: true }
  it('lưu khi giỏ đã sửa và mọi món còn bán', () => {
    expect(preorderSheetAction(base)).toEqual({ kind: 'save', label: 'Lưu món đặt trước', disabled: false })
  })
  it('khoá khi còn món hết, chưa sửa gì, hoặc chưa chọn món nào', () => {
    expect(preorderSheetAction({ ...base, unavailableCount: 1 }).disabled).toBe(true)
    expect(preorderSheetAction({ ...base, dirty: false }).disabled).toBe(true)
    expect(preorderSheetAction({ ...base, hadItems: false, lineCount: 0 }).disabled).toBe(true)
  })
  it('bỏ hết món đang có → Bỏ hết món (hộp hỏi lại trước khi gọi huỷ)', () => {
    expect(preorderSheetAction({ ...base, lineCount: 0 })).toEqual({ kind: 'clear', label: 'Bỏ hết món', disabled: false })
  })
})

describe('activePreorder', () => {
  it('bỏ qua đơn đã huỷ còn nằm trong hàng chờ đối soát', () => {
    const row = (orderId: string, orderStatus: string) => ({ orderId, orderStatus, reservationId: 'r1' }) as ReservationPreorderRow
    expect(activePreorder([row('cu', 'cancelled'), row('moi', 'pending')], 'r1')?.orderId).toBe('moi')
    expect(activePreorder([row('cu', 'cancelled')], 'r1')).toBeUndefined()
  })
})

describe('preorderPrintKind', () => {
  const before = { needsReview: true, needsPrint: false, releasedRevision: 0 }
  it('lần đầu → phiếu gốc', () => {
    expect(preorderPrintKind('original', before, { revision: 1, releasedRevision: 1, needsPrint: true })).toBe('original')
  })
  it('sửa sau khi đã in → phiếu điều chỉnh', () => {
    expect(preorderPrintKind('original', { ...before, releasedRevision: 1 }, { revision: 2, releasedRevision: 2, needsPrint: true })).toBe('adjustment')
  })
  it('đã duyệt nhưng chưa in được rồi sửa → vẫn là phiếu gốc', () => {
    expect(preorderPrintKind('original', { ...before, releasedRevision: 1, needsPrint: true }, { revision: 2, releasedRevision: 2, needsPrint: true })).toBe('original')
  })
  it('giữ cách cũ: in lại bản hiện tại', () => {
    const done = { needsReview: false, needsPrint: false, releasedRevision: 1 }
    expect(preorderPrintKind('original', done, { revision: 1, releasedRevision: 1, needsPrint: false })).toBe('reprint')
    expect(preorderPrintKind('original', done, { revision: 3, releasedRevision: 3, needsPrint: false })).toBe('adjustment')
    expect(preorderPrintKind('reprint', done, { revision: 1, releasedRevision: 1, needsPrint: false })).toBe('reprint')
  })
})
