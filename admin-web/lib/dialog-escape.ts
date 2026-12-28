// Luật phím Esc của hộp thoại dùng chung (components/ui/dialog.tsx) — phần THUẦN để test được ở node.
//
// Vì sao phải bắt phím thay vì chỉ dựa vào sự kiện `cancel`: Chrome chỉ cho chặn `cancel` MỘT lần. Bấm Esc lần nữa mà
// chưa bấm gì khác trong trang thì `cancel` không chặn được, trình duyệt tự đóng <dialog> trong khi React vẫn tưởng đang mở
// → hộp chết tới khi tải lại trang. Chặn ngay ở phím Esc thì trình duyệt không đóng nữa.

/** `run`: chặn trình duyệt + gọi xử lý Esc · `block`: chỉ chặn trình duyệt · `ignore`: không đụng tới. */
export type EscapeAction = 'run' | 'block' | 'ignore'

type EscapeEvent = Pick<KeyboardEvent, 'key' | 'repeat' | 'isComposing' | 'keyCode' | 'defaultPrevented' | 'target'>

export function escapeKeyAction(event: EscapeEvent, isTop: boolean): EscapeAction {
  // defaultPrevented: hộp khác vừa xử lý chính lần bấm này (hộp trên đóng xong thì hộp dưới thành "trên cùng").
  if (event.key !== 'Escape' || event.defaultPrevented || !isTop) return 'ignore'
  // Đang gõ dở bằng bộ gõ (229 = trình duyệt chỉ báo qua keyCode): Esc chỉ huỷ chữ đang gõ. Giữ phím: chỉ tính lần đầu.
  if (event.isComposing || event.keyCode === 229 || event.repeat) return 'block'
  // Ô tìm đang có chữ: trình duyệt tự xoá chữ và không đóng hộp — giữ nguyên thói quen đó.
  const target = event.target as { type?: string; value?: string } | null
  if (target?.type === 'search' && target.value) return 'ignore'
  return 'run'
}

type StackItem = Pick<HTMLDialogElement, 'open' | 'isConnected'>

/** Đưa hộp lên trên cùng của danh sách hộp đang mở (cùng thứ tự showModal), bỏ luôn hộp đã gỡ khỏi trang. */
export function bringToTop<T extends StackItem>(stack: T[], item: T): void {
  const rest = stack.filter((other) => other !== item && other.isConnected)
  stack.splice(0, stack.length, ...rest, item)
}

/** Hộp mở sau cùng. Hộp bị gỡ khỏi trang lúc đang mở vẫn giữ `open` = true nên phải xem cả isConnected. */
export function topOpen<T extends StackItem>(stack: T[]): T | undefined {
  return stack.findLast((item) => item.open && item.isConnected)
}
