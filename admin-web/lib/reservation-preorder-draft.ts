// Logic thuần của "Chọn món" cho đặt bàn chưa đến (T-009): snapshot → dòng nháp → p_items, món nào đã hết,
// nút chính của hộp, loại phiếu cần in. Không tính tổng chính thức — tổng là totalAmount server trả.
import type { PosManualItem } from '@/lib/actions/pos-order'
import type { PreorderPrintKind, PreorderSnapshot, ReservationPreorderRow } from '@/lib/actions/reservation-preorders'
import type { PosMenuCategory } from '@/app/admin/pos/manual-order-sheet'

export type PreorderSnapshotItem = PreorderSnapshot['items'][number]

export type PreorderDraftLine = PosManualItem & {
  lineId: string
  name: string
  unitPrice: number
  toppingNames?: string[]
}

const toppingSum = (item: PreorderSnapshotItem) => (item.toppings ?? []).reduce((sum, topping) => sum + topping.price, 0)

/** Thành tiền một dòng snapshot: `price` chưa gồm topping. */
export const snapshotLineTotal = (item: PreorderSnapshotItem) => (item.price + toppingSum(item)) * item.quantity

const menuItemOf = (categories: PosMenuCategory[], id: string) =>
  categories.flatMap((category) => category.items).find((item) => item.id === id)

/**
 * Dòng còn bán được không: menu POS chỉ chứa món / lựa chọn / topping đang bán (page.tsx lọc sẵn), nên
 * "không tìm thấy" = đã bỏ khỏi menu hoặc đang tạm hết.
 */
export function isDraftLineAvailable(line: PosManualItem, categories: PosMenuCategory[]): boolean {
  const item = menuItemOf(categories, line.menu_item_id)
  if (!item) return false
  if (line.variant_id) {
    if (!item.variants.some((variant) => variant.id === line.variant_id)) return false
  } else if (item.hasVariantGroup) return false
  return (line.topping_ids ?? []).every((id) => item.toppings.some((topping) => topping.id === id))
}

/** Nạp món đang có vào hộp. Còn bán → giá theo menu hiện tại; đã hết → giữ tên + giá lúc lưu. */
export function snapshotToDraft(items: PreorderSnapshotItem[], categories: PosMenuCategory[]): PreorderDraftLine[] {
  return items.map((snapshot, index) => {
    const line: PreorderDraftLine = {
      lineId: `saved-${index}`,
      menu_item_id: snapshot.menu_item_id ?? '',
      quantity: snapshot.quantity,
      variant_id: snapshot.variant_id ?? null,
      topping_ids: (snapshot.toppings ?? []).flatMap((topping) => (topping.id ? [topping.id] : [])),
      note: snapshot.note ?? null,
      name: snapshot.name,
      toppingNames: (snapshot.toppings ?? []).map((topping) => topping.name),
      unitPrice: snapshot.price + toppingSum(snapshot),
    }
    if (!isDraftLineAvailable(line, categories)) return line
    const item = menuItemOf(categories, line.menu_item_id)!
    const variant = item.variants.find((option) => option.id === line.variant_id)
    const toppings = item.toppings.filter((topping) => line.topping_ids!.includes(topping.id))
    return {
      ...line,
      unitPrice: (variant ? variant.price : item.price) + toppings.reduce((sum, topping) => sum + topping.price, 0),
    }
  })
}

export function draftToItems(lines: PreorderDraftLine[]): PosManualItem[] {
  return lines.map((line) => ({
    menu_item_id: line.menu_item_id,
    quantity: line.quantity,
    variant_id: line.variant_id ?? null,
    topping_ids: line.topping_ids ?? [],
    note: line.note ?? null,
  }))
}

export type PreorderSheetAction = { kind: 'save' | 'clear'; label: string; disabled: boolean }

/** Nút chính của hộp: bỏ hết món đang có → "Bỏ hết món" (hỏi lại); món hết hoặc chưa sửa gì → khoá lưu. */
export function preorderSheetAction({ hadItems, lineCount, unavailableCount, dirty }: {
  hadItems: boolean; lineCount: number; unavailableCount: number; dirty: boolean
}): PreorderSheetAction {
  if (hadItems && lineCount === 0) return { kind: 'clear', label: 'Bỏ hết món', disabled: false }
  return { kind: 'save', label: 'Lưu món đặt trước', disabled: lineCount === 0 || unavailableCount > 0 || !dirty }
}

/** Đơn đặt trước còn sống của một đặt bàn (hàng chờ còn giữ cả đơn đã huỷ đang chờ đối soát). */
export const activePreorder = (rows: ReservationPreorderRow[], reservationId: string) =>
  rows.find((row) => row.reservationId === reservationId && row.orderStatus !== 'cancelled')

/**
 * Loại phiếu thật sự cần xin. `before` = hàng lúc bấm, `fresh` = hàng sau khi đã duyệt.
 * Sửa món sau khi đã in: bản mới chưa có phiếu nào nên nhìn `fresh` sẽ tưởng là phiếu gốc (server từ chối
 * "Phiếu gốc đã có") — phải xét `before`: đã duyệt, đã in, rồi mới sửa → phiếu điều chỉnh.
 */
export function preorderPrintKind(
  requested: PreorderPrintKind,
  before: Pick<ReservationPreorderRow, 'needsReview' | 'needsPrint' | 'releasedRevision'>,
  fresh: Pick<ReservationPreorderRow, 'needsPrint' | 'releasedRevision'>,
): PreorderPrintKind {
  if (requested !== 'original') return requested
  // Bản hiện tại đã có phiếu → in lại, dù là bản thứ mấy: ghi "điều chỉnh" thì bếp tưởng món mới, làm hai lần.
  if (fresh.releasedRevision > 0 && !fresh.needsPrint) return 'reprint'
  if (before.needsReview && before.releasedRevision > 0 && !before.needsPrint) return 'adjustment'
  return requested
}
