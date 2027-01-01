import { BILL_EDIT_CONNECTION_ERROR } from '@/lib/pos-bill-history'
import type { PrintRequest } from '@/lib/print/print-request'

type PrintResult = { ok: true } | { ok: false; error: string }
type PrintDocument = (req: PrintRequest) => Promise<PrintResult>

// Chrome / Node / Firefox / Safari mỗi nơi một câu khi không tới được máy chủ.
const NETWORK_FAILURE = /failed to fetch|fetch failed|networkerror|load failed/i
const printReason = (message: string) => (NETWORK_FAILURE.test(message) ? 'mất kết nối' : message)

/** In sau khi việc chính đã lưu: trả câu lỗi hoặc null, không ném. */
async function printError(req: PrintRequest, printDocument: PrintDocument): Promise<string | null> {
  try {
    const result = await printDocument(req)
    return result.ok ? null : printReason(result.error)
  } catch (e) {
    return e instanceof Error ? printReason(e.message) : 'Không in được phiếu'
  }
}

/** Thu ngân thêm món rồi chọn in: phiếu bếp + phiếu bàn của lượt đó, như khi duyệt món nhân viên gọi. Trả câu lỗi hoặc null — không ném, món đã lưu rồi. */
export async function printAddedItems(
  orderId: string,
  printDocument: PrintDocument,
): Promise<string | null> {
  return printError({ kind: 'order', orderId }, printDocument)
}

/** Thu tiền xong: in hoá đơn cho khách. Trả câu lỗi hoặc null — không ném, tiền đã ghi rồi. */
export function printPaidBill(sessionIds: string[], printDocument: PrintDocument): Promise<string | null> {
  return printError({ kind: 'bill', sessionIds, paid: true }, printDocument)
}

/** Câu báo khi đã thu tiền mà hoá đơn không ra. */
export const paidBillFailure = (error: string) =>
  `Đã thu tiền nhưng chưa in được hoá đơn: ${error.replace(/\.$/, '')}. In lại ở Hoá đơn, mục Đã thanh toán, bấm hình máy in.`

/** Nút "In lại" của một lượt: đủ phiếu bếp + phiếu bàn. */
export function reprintRequest(orderId: string): PrintRequest {
  return { kind: 'order', orderId, reprint: true }
}

/**
 * "Duyệt & in bếp": duyệt đơn rồi in qua printDocument (cùng khoá chống in trùng với đường tự in của server —
 * auto_kitchen_print_enqueue, mig 131: order:<id>:kitchen:<trạm> / order:<id>:table, nên không có thêm phiếu bếp thứ hai).
 * Duyệt lỗi → không in. Duyệt được mà in lỗi → vẫn ok kèm printError (đơn đã vào bếp, chỉ thiếu tờ giấy).
 * Đơn đã duyệt từ trước (already) vẫn gọi in: ở chế độ phần mềm in khoá tự nhiên chặn trùng; ở chế độ trình duyệt
 * thu ngân vốn cần tờ giấy.
 */
export async function confirmAndPrint(
  orderId: string,
  deps: {
    confirmOrder: (orderId: string) => Promise<{ ok: true; already: boolean } | { ok: false; error: string }>
    printDocument: PrintDocument
  },
): Promise<{ ok: false; error: string } | { ok: true; already: boolean; printError: string | null }> {
  const res = await deps.confirmOrder(orderId)
  if (!res.ok) return { ok: false, error: res.error }
  return { ok: true, already: res.already, printError: await printError({ kind: 'order', orderId }, deps.printDocument) }
}

/** Duyệt yêu cầu huỷ món rồi in phiếu huỷ (nếu chọn). Duyệt lỗi → không in; in lỗi → vẫn ok kèm printError. */
export async function decideAndPrint(
  requestId: string,
  print: boolean,
  deps: {
    decideItemVoid: (requestId: string, approve: boolean) => Promise<{ ok: true; orderItemId: string; changeId: string | null } | { ok: false; error: string }>
    printDocument: PrintDocument
  },
): Promise<{ ok: false; error: string } | { ok: true; printError: string | null }> {
  // Server action tự nó không ném, nhưng mất mạng giữa trình duyệt và máy chủ thì có.
  const res = await deps.decideItemVoid(requestId, true).catch(() => ({ ok: false as const, error: BILL_EDIT_CONNECTION_ERROR }))
  if (!res.ok) return { ok: false, error: res.error }
  return { ok: true, printError: print ? await printVoidSlip(res.orderItemId, res.changeId, deps.printDocument) : null }
}

/** In phiếu huỷ: changeId null = bỏ cả dòng. Trả câu lỗi hoặc null. */
export function printVoidSlip(orderItemId: string, changeId: string | null, printDocument: PrintDocument): Promise<string | null> {
  return printError({ kind: 'void_slip', orderItemId, changeId }, printDocument)
}

/** Phiếu huỷ của một lần giảm số lượng. Không biết lần nào thì thôi: in với changeId null ra phiếu huỷ CẢ dòng. */
export async function printQuantityCut(orderItemId: string, changeId: string | null, printDocument: PrintDocument): Promise<string | null> {
  if (!changeId) return 'không tìm thấy lần giảm số lượng vừa lưu'
  return printVoidSlip(orderItemId, changeId, printDocument)
}

const slipFailure = (saved: string, error: string) =>
  `${saved} nhưng chưa in được phiếu huỷ: ${error.replace(/\.$/, '')}. Nhớ báo bếp.`

/** Câu báo khi món đã huỷ mà phiếu không ra. */
export const voidSlipFailure = (error: string) => slipFailure('Đã huỷ món', error)

/** Như trên, cho hộp Số lượng: hộp mở từ lúc bill còn cũ có thể vừa lưu một lần TĂNG, nên không nói "đã huỷ". */
export const quantitySlipFailure = (error: string) => slipFailure('Đã lưu số lượng', error)
