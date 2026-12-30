import type { PrintSettings } from '@/lib/print/print-settings'
import { BELL_STYLES, type BellStyle } from '@/lib/bell-settings'
import { hasBankAccount, type BankAccountFields } from '@/lib/vietqr'
import { bankName } from '@/lib/vietqr-banks'

// Danh mục của Cài đặt chung. Thứ tự = việc hay đụng tới lên trước; phần chỉ MEVO sửa được nằm cuối.
export const SETTINGS_SECTIONS = [
  { id: 'nhan-don', label: 'Nhận đơn và giờ phục vụ' },
  { id: 'thong-tin', label: 'Thông tin quán' },
  { id: 'mini-app', label: 'Hiển thị trên Mini App' },
  { id: 'in-an', label: 'In ấn và mẫu hoá đơn' },
  { id: 'tai-khoan', label: 'Tài khoản nhận tiền' },
  { id: 'ca-ngay', label: 'Ca và ngày kinh doanh' },
  { id: 'am-thanh', label: 'Âm thanh thông báo' },
  { id: 'quy-trinh', label: 'Quy trình vận hành' },
] as const satisfies ReadonlyArray<{ id: string; label: string }>

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id']

/** Mở thẳng một mục: /admin/settings?muc=in-an. Giá trị lạ → null (như không ghi gì). */
export function parseSettingsSection(raw: unknown): SettingsSectionId | null {
  return SETTINGS_SECTIONS.find((s) => s.id === raw)?.id ?? null
}

/** Dòng nhỏ dưới tên mục: đang đặt thế nào, hoặc bên trong có gì. */
export function settingsSummaries(s: {
  accepting: boolean
  servingHours: ReadonlyArray<{ open: string; close: string }>
  print: Pick<PrintSettings, 'mode'> | null
  bank: BankAccountFields
  businessDayStart: string
  cashShiftRequired: boolean
  bell: BellStyle
}): Record<SettingsSectionId, string> {
  const gio = s.servingHours.length ? s.servingHours.map((c) => `${c.open}–${c.close}`).join(', ') : 'Mở cả ngày'
  return {
    'nhan-don': `${s.accepting ? 'Đang nhận đơn' : 'Đang tạm ngừng nhận đơn'} · ${gio}`,
    'thong-tin': 'Tên, địa chỉ, điện thoại, logo',
    'mini-app': 'Banner, wifi, lời nhắn, điều khoản',
    'in-an': !s.print ? 'Cách in, mẫu hoá đơn' : s.print.mode === 'agent' ? 'Nhiều nơi, qua phần mềm in' : 'Một nơi, bằng trình duyệt',
    'tai-khoan': hasBankAccount(s.bank) ? `${bankName(s.bank.bank_bin)} · số cuối ${s.bank.bank_account_number.slice(-4)}` : 'Chưa khai báo',
    'ca-ngay': `Sang ngày mới lúc ${s.businessDayStart}${s.cashShiftRequired ? ' · Bắt buộc mở ca' : ''}`,
    'am-thanh': BELL_STYLES.find((b) => b.value === s.bell)?.label ?? '',
    'quy-trinh': 'Chỉ xem, MEVO cấu hình',
  }
}
