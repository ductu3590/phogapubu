import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CONFIG_TABS, configTabFor, settingsTabs } from './config-dialog'
import { adminPathAllowed } from '@/lib/auth/roles'

// Mỗi tab của hộp thoại cấu hình phải có trang thật + route chặn trong slot @modal — thiếu route chặn
// thì bấm tab sẽ rời POS sang trang đầy đủ (mất POS đang chạy phía sau).
describe('hộp thoại cấu hình (ST-3)', () => {
  it('mọi tab có trang thật và route chặn @modal/(.)<trang>', () => {
    for (const tab of CONFIG_TABS) {
      const segment = tab.href.replace('/admin/', '')
      expect(existsSync(join(__dirname, segment, 'page.tsx')), `thiếu trang ${tab.href}`).toBe(true)
      expect(existsSync(join(__dirname, '@modal', '(config)', `(.)${segment}`, 'page.tsx')), `thiếu route chặn cho ${tab.href}`).toBe(true)
    }
  })

  it('POS, Bếp, Báo cáo (2026-11-16) KHÔNG mở thành hộp thoại (Đặt bàn thì có, từ 2026-10-04)', () => {
    for (const segment of ['pos', 'kitchen', 'reports']) {
      expect(existsSync(join(__dirname, '@modal', '(config)', `(.)${segment}`))).toBe(false)
    }
  })
})

// Bấm "Sửa mẫu hoá đơn" trong hộp Cài đặt: Next giữ nguyên nội dung cũ của slot @modal (điều hướng mềm, trang mới không
// có trong slot) → hộp phải tự ẩn, không thì nó che mất trang vừa mở.
describe('trang con của Cài đặt là trang riêng', () => {
  it('hộp thoại chỉ hiện ở đúng địa chỉ của tab', () => {
    expect(configTabFor('/admin/settings')?.label).toBe('Cài đặt chung')
    expect(configTabFor('/admin/settings/bill-template')).toBeUndefined()
    expect(configTabFor('/admin/pos')).toBeUndefined()
  })
  it('mẫu hoá đơn có trang thật, không có route chặn trong @modal', () => {
    expect(existsSync(join(__dirname, 'settings/bill-template/page.tsx'))).toBe(true)
    expect(existsSync(join(__dirname, '@modal/(config)/(.)settings/bill-template'))).toBe(false)
  })
})

describe('Sổ thu chi (mig 122)', () => {
  it('CONFIG_TABS có /admin/cashbook, không thuộc nhóm Cài đặt', () => {
    const tab = CONFIG_TABS.find((t) => t.href === '/admin/cashbook')
    expect(tab?.label).toBe('Sổ thu chi')
    expect(tab && 'settings' in tab).toBe(false)
    expect(settingsTabs('store_owner').map((t) => t.href)).not.toContain('/admin/cashbook')
  })
  it('thu ngân và quản lý mở được /admin/cashbook', () => {
    expect(adminPathAllowed('store_cashier', '/admin/cashbook')).toBe(true)
    expect(adminPathAllowed('store_manager', '/admin/cashbook')).toBe(true)
  })
})

describe('tab trong ⚙ Cài đặt (2026-10-13)', () => {
  it('chủ quán: Cài đặt chung · Sơ đồ bàn & QR (2026-11-16) · Nhân viên · Ưu đãi & Vòng quay · Bảo mật', () => {
    expect(settingsTabs('store_owner').map((t) => t.href))
      .toEqual(['/admin/settings', '/admin/tables', '/admin/staff', '/admin/vouchers', '/admin/account'])
  })
  it('thu ngân chỉ có Bảo mật (một tab → không hiện hàng tab), và mở được trang đó', () => {
    const tabs = settingsTabs('store_cashier')
    expect(tabs.map((t) => t.href)).toEqual(['/admin/account'])
    expect(tabs.every((t) => adminPathAllowed('store_cashier', t.href))).toBe(true)
  })
  it('quản lý cũng chỉ có Bảo mật (không thấy Cài đặt chung / Nhân viên / Ưu đãi), và mở được trang đó', () => {
    const tabs = settingsTabs('store_manager')
    expect(tabs.map((t) => t.href)).toEqual(['/admin/account'])
    expect(tabs.every((t) => adminPathAllowed('store_manager', t.href))).toBe(true)
  })
})
