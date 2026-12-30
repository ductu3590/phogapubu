// Họ tên thật của nhân viên (mevo_operators.display_name): POS, phiếu bếp, lịch sử duyệt đều hiện tên này. Tài khoản tạo
// sẵn hay để "Nhân viên 1", "NV1"… thì hỏi lại lúc mở trình duyệt (components/real-name-prompt.tsx).

export const NAME_MAX_LENGTH = 60

// So nguyên dấu: "Phúc Vũ" là tên người, "phục vụ" / "phuc vu" thì không.
const ROLE_WORDS = [
  'nhân viên phục vụ', 'nhan vien phuc vu', 'nhân viên', 'nhan vien', 'phục vụ', 'phuc vu', 'thu ngân', 'thu ngan',
  'quản lý', 'quản lí', 'quan ly', 'chủ quán', 'chu quan', 'tài khoản', 'tai khoan',
  'nhanvien', 'phucvu', 'thungan', 'quanly', 'nv', 'pv', 'tn', 'ql', 'pos', 'admin', 'staff', 'cashier', 'manager',
  'user', 'test', 'ca', 'số', 'so',
]

export const cleanName = (value: unknown): string =>
  typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/g, ' ') : ''

/** Chưa phải tên người: để trống, là email / tên đăng nhập, hoặc bỏ chữ vai trò và số đi thì không còn gì. */
export function isPlaceholderName(value: unknown, email?: string | null): boolean {
  const name = cleanName(value).toLowerCase()
  if (!name || name.includes('@')) return true
  if (email && name === email.split('@')[0].toLowerCase()) return true
  let rest = ` ${name.replace(/[^\p{L}]+/gu, ' ').trim()} `
  for (const word of ROLE_WORDS) rest = rest.replaceAll(` ${word} `, ' ')
  // Còn đúng một chữ cái ("Nhân viên A") cũng chưa phải tên.
  return rest.replaceAll(' ', '').length < 2
}

export function parseRealName(value: unknown, email?: string | null): { ok: true; name: string } | { ok: false; error: string } {
  const name = cleanName(value)
  if (!name) return { ok: false, error: 'Nhập họ và tên' }
  if (name.length > NAME_MAX_LENGTH) return { ok: false, error: `Tên tối đa ${NAME_MAX_LENGTH} ký tự` }
  if (isPlaceholderName(name, email)) return { ok: false, error: 'Nhập họ tên thật, ví dụ Nguyễn Văn An' }
  return { ok: true, name }
}
