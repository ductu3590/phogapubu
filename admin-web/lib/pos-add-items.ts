// Gửi món thu ngân thêm tay khi mạng yếu. Server chống trùng theo mã thao tác (client_request_id), nên khi CHƯA RÕ món đã
// lưu hay chưa thì giỏ phải giữ nguyên để gửi lại đúng mã cũ. Đổi giỏ lúc đó là đổi mã: khách bị tính và bếp nấu hai lần.

export type AddItemsFailure = {
  ok: false
  error: string
  /** Không biết server đã lưu hay chưa. */
  uncertain?: boolean
  /** Lần gửi NÀY chắc chắn chưa lưu, nhưng chưa hỏi tới mã thao tác nên không nói gì về lần gửi TRƯỚC còn chưa rõ. */
  thisTryOnly?: boolean
}
export type AddItemsResult = { ok: true } | AddItemsFailure

export const UNSURE_MESSAGE = 'Chưa rõ món đã lưu hay chưa. Bấm lại để kiểm tra, không tạo trùng.'
export const UNSURE_CLOSED_BANNER = 'Chưa rõ món vừa gửi đã lưu hay chưa. Xem lại bill trước khi thêm tiếp.'

/** Lỗi của RPC thêm món. Không có mã Postgres / PostgREST = không tới được DB hoặc mất phản hồi giữa đường. */
export function addItemsRpcFailure(error: { message: string; code?: string | null }): AddItemsFailure {
  const code = error.code ?? ''
  // PGRST001: PostgREST mất kết nối DB giữa câu lệnh — có mã nhưng vẫn có thể đã ghi.
  if (!/^(PGRST\w+|[0-9A-Z]{5})$/.test(code) || code === 'PGRST001') return { ok: false, error: error.message, uncertain: true }
  // P0001 = RPC tự RAISE. Mã khác (hết giờ, hết phiên đăng nhập…) chỉ cho biết lần này chưa ghi.
  return code === 'P0001' ? { ok: false, error: error.message } : { ok: false, error: error.message, thisTryOnly: true }
}

/** Gọi lệnh thêm món, không bao giờ ném: ném nghĩa là mất phản hồi, tức chưa rõ. */
export async function sendAddItems(send: () => Promise<AddItemsResult>): Promise<AddItemsResult> {
  try {
    return await send()
  } catch (e) {
    // warn, không error: đã báo ngay trong hộp; error làm bản chạy thử bật bảng lỗi đè lên màn hình.
    console.warn(e)
    return { ok: false, error: UNSURE_MESSAGE, uncertain: true }
  }
}

/** `unsure` = có lần gửi chưa rõ kết quả; giữ nguyên cả trong lúc gửi lại. */
export type SendState = { sending: boolean; unsure: boolean; error: string | null }

export const SEND_IDLE: SendState = { sending: false, unsure: false, error: null }
export const cartLocked = (state: SendState) => state.sending || state.unsure
export const sendStarted = (state: SendState): SendState => ({ sending: true, unsure: state.unsure, error: null })

export function sendFailed(state: SendState, failure: AddItemsFailure): SendState {
  if (failure.uncertain) return { sending: false, unsure: true, error: UNSURE_MESSAGE }
  if (state.unsure && failure.thisTryOnly) return { sending: false, unsure: true, error: `${UNSURE_MESSAGE} (${failure.error})` }
  return { sending: false, unsure: false, error: failure.error }
}
