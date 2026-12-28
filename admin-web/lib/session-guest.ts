// Khách của bàn / đặt bàn: tên + số khách, MỘT chỗ ghép chữ cho ô Sơ đồ, thanh Timeline, Danh sách và đầu hoá đơn.
// Phiên lấy từ `guest_name`, `party_size` (mig 158: đặt bàn đã nhận khách). DB cũ không trả thì coi như không có khách.

export type Guest = { name: string; count: number | null }
export type SessionGuestFields = { guest_name?: string | null; party_size?: number | null }

export function toGuest(name: string | null | undefined, count: number | null | undefined): Guest | null {
  const trimmed = name?.trim()
  if (!trimmed) return null
  return { name: trimmed, count: count && count > 0 ? count : null }
}

export function sessionGuest(session: SessionGuestFields | undefined): Guest | null {
  return session ? toGuest(session.guest_name, session.party_size) : null
}

/** "Anh Long · 6 khách" */
export function guestLabel(guest: Guest): string {
  return guest.count ? `${guest.name} · ${guest.count} khách` : guest.name
}

/** "Anh Long (6K)" — thanh Timeline hẹp, cùng kiểu với thanh đặt bàn. */
export function guestShortLabel(guest: Guest): string {
  return guest.count ? `${guest.name} (${guest.count}K)` : guest.name
}
