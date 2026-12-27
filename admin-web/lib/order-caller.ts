// Nhãn "ai gọi lượt này" trên POS. Tên lấy từ `created_by_name` (mig 156-157);
// DB cũ không trả trường này (undefined) thì coi như không có tên và giữ nhãn cũ.

/** Tên người gọi đã cắt khoảng trắng; rỗng / thiếu = null. */
export function callerName(name: string | null | undefined): string | null {
  return name?.trim() || null
}

export function orderCallerLabel(
  source: string,
  name: string | null | undefined,
  customerLabel = 'QR khách tại bàn',
): string {
  const caller = callerName(name)
  if (source === 'staff') return caller ? `NV: ${caller}` : 'NV đặt hộ'
  if (source === 'pos') return caller ? `Thu ngân: ${caller}` : 'Thu ngân ghi tay'
  if (source === 'reservation_preorder') return 'Đặt trước'
  return customerLabel
}
