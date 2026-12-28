// Request này có phải lượt CHUYỂN TRANG / tải sẵn trong ứng dụng (fetch của Next), không phải tải cứng cả trang?
//
// Dùng ở proxy.ts. Không dựa được vào header `rsc`: Next 16 gỡ các header Flight khỏi request trước khi gọi proxy. Trình
// duyệt tự gắn `sec-fetch-dest` (trang không giả được): tải cứng = `document`, fetch = `empty`, khung in = `iframe`.
// Thiếu header (trình duyệt cũ, http qua IP mạng nội bộ) → false → proxy kiểm đầy đủ như tải cứng.
//
// CHỈ /admin và /staff: mọi trang ở hai khu này tự gọi requireAdminPageOrRedirect / requireStaffAreaOrRedirect (có test
// quét trong proxy.test.ts). /mevo chỉ chặn ở layout nên không được đi đường tắt.
const SELF_GUARDED = ['/admin', '/staff'] as const

export function isInAppNavigation(method: string, pathname: string, headers: Headers): boolean {
  if (method !== 'GET' || headers.get('sec-fetch-dest') !== 'empty') return false
  return SELF_GUARDED.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}
