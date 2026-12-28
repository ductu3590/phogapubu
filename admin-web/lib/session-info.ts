// Tên khách + ghi chú của bàn (mig 159). Chỉ cho quán xem: không in lên bill / phiếu bếp, không trả cho Mini App.
import type { SimpleResult } from '@/lib/actions/table-session'

export const CUSTOMER_NAME_MAX = 60
export const SESSION_NOTE_MAX = 200
export const SESSION_INFO_NETWORK_ERROR = 'Chưa lưu được, kiểm tra lại mạng!'
export const SESSION_INFO_SERVER_ERROR = 'Chưa lưu được, tải lại trang rồi thử lại.'

/** Thiếu trường = không đổi; chuỗi rỗng = xoá. */
export type SessionInfoPatch = { customerName?: string; note?: string }
type SessionInfoValues = { name: string; note: string }

/** Chỉ lấy ô đã sửa (khác khoảng trắng đầu cuối không tính là sửa); null = không có gì để gửi. */
export function sessionInfoPatch(before: SessionInfoValues, after: SessionInfoValues): SessionInfoPatch | null {
  const patch: SessionInfoPatch = {}
  const name = after.name.trim()
  const note = after.note.trim()
  if (name !== before.name.trim()) patch.customerName = name
  if (note !== before.note.trim()) patch.note = note
  return Object.keys(patch).length > 0 ? patch : null
}

export function sessionNote(s: { note?: string | null } | undefined): string | null {
  return s?.note?.trim() || null
}

/** Mốc chốt lúc mở form: mã phiên đi cùng chữ, đổi `session` giữa chừng không ghi nhầm sang bàn khác. */
export function sessionInfoSnapshot(s: { session_id: string; guest_name?: string | null; note?: string | null }) {
  return { sessionId: s.session_id, name: s.guest_name?.trim() ?? '', note: sessionNote(s) ?? '' }
}

/** Một lần bấm "Lưu": không đổi gì thì xong luôn, không gọi server. Không bao giờ ném. */
export async function saveSessionInfo(
  sessionId: string,
  before: SessionInfoValues,
  after: SessionInfoValues,
  send: (sessionId: string, patch: SessionInfoPatch) => Promise<SimpleResult>,
  onSavingChange?: (saving: boolean) => void,
): Promise<SimpleResult> {
  const patch = sessionInfoPatch(before, after)
  if (!patch) return { ok: true }
  onSavingChange?.(true)
  try {
    return await send(sessionId, patch)
  } catch (e) {
    console.warn(e)
    return { ok: false, error: SESSION_INFO_NETWORK_ERROR }
  } finally {
    onSavingChange?.(false)
  }
}
