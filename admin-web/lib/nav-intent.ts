// Đoán "sắp bấm" để tải sẵn NỘI DUNG trang (2026-12-28). Next chỉ tự tải sẵn khung chờ của trang động; rê chuột vào nút
// trung bình vài trăm ms trước khi bấm, vừa đủ để lấy xong nội dung.
//
// Chờ HOVER_MS mới tính là có ý: lướt chuột ngang thanh menu không kéo theo cả loạt trang. Chạm màn hình thì tính ngay.
export const HOVER_MS = 65

export type NavIntent = { hover: () => void; touch: () => void; cancel: () => void }

export function createNavIntent(onChange: (active: boolean) => void, delay = HOVER_MS): NavIntent {
  let timer: ReturnType<typeof setTimeout> | null = null
  const clear = () => { if (timer) clearTimeout(timer); timer = null }
  return {
    hover() { clear(); timer = setTimeout(() => { timer = null; onChange(true) }, delay) },
    touch() { clear(); onChange(true) },
    // Rời nút / đã bấm: thôi tải sẵn. Để nguyên thì mỗi lần cache bị xoá (Realtime refresh) Next lại tải đủ trang đó.
    cancel() { clear(); onChange(false) },
  }
}
