// Giỏ nháp của hộp chọn món: gộp món trùng và giữ mã thao tác chống tạo món hai lần.
import type { PreorderDraftLine } from './reservation-preorder-draft'

// Hai dòng là "cùng một món" khi trùng món, lựa chọn, ghi chú (rỗng = không có) và tập topping (không tính thứ tự).
const lineKey = (line: PreorderDraftLine) =>
  JSON.stringify([line.menu_item_id, line.variant_id ?? null, line.note || null, [...(line.topping_ids ?? [])].sort()])

/**
 * Trùng → cộng số lượng vào dòng đang có (giữ lineId + vị trí, lấy giá mới); khác → thêm cuối giỏ.
 * Chỉ đụng dòng trùng đầu tiên: các dòng trùng sẵn có (đặt bàn đã lưu) giữ nguyên.
 */
export function mergeDraftLine(
  lines: PreorderDraftLine[],
  added: PreorderDraftLine,
  maxQuantity = Infinity,
): PreorderDraftLine[] {
  const key = lineKey(added)
  const index = lines.findIndex((line) => lineKey(line) === key)
  if (index < 0) return [...lines, { ...added, quantity: Math.min(maxQuantity, added.quantity) }]
  return lines.map((line, i) =>
    i === index ? { ...added, lineId: line.lineId, quantity: Math.min(maxQuantity, line.quantity + added.quantity) } : line,
  )
}

/**
 * Mã thao tác của giỏ: gửi lại giỏ giữ nguyên (sau lỗi mạng, bằng nút nào cũng vậy) dùng lại mã cũ để server
 * trả đúng lượt đã tạo; giỏ đổi (`changed`) mới đổi mã.
 */
export function createCartRequest(newId: () => string = () => crypto.randomUUID()) {
  let current: string | null = null
  return {
    id: () => (current ??= newId()),
    changed: () => { current = null },
  }
}
