import { describe, expect, it } from 'vitest'
import { SETTINGS_SECTIONS, parseSettingsSection, settingsSummaries } from './settings-sections'

const goc: Parameters<typeof settingsSummaries>[0] = {
  accepting: true, servingHours: [], print: { mode: 'browser' }, businessDayStart: '04:00', cashShiftRequired: false, bell: 'double',
  bank: { bank_bin: null, bank_account_number: null, bank_account_name: null },
}

describe('danh mục Cài đặt chung', () => {
  it('mọi mục có dòng tóm tắt', () => {
    const s = settingsSummaries(goc)
    for (const { id } of SETTINGS_SECTIONS) expect(s[id], id).not.toBe('')
    expect(Object.keys(s)).toHaveLength(SETTINGS_SECTIONS.length)
  })
  it('nói đúng tình trạng đang đặt', () => {
    expect(settingsSummaries(goc)).toMatchObject({
      'nhan-don': 'Đang nhận đơn · Mở cả ngày', 'in-an': 'Một nơi, bằng trình duyệt', 'tai-khoan': 'Chưa khai báo', 'ca-ngay': 'Sang ngày mới lúc 04:00',
    })
    expect(settingsSummaries({
      ...goc, accepting: false, print: { mode: 'agent' }, cashShiftRequired: true, bell: 'soft',
      servingHours: [{ open: '10:00', close: '14:00' }, { open: '17:00', close: '23:00' }],
      bank: { bank_bin: '970436', bank_account_number: '0011001234567', bank_account_name: 'DO DUC TU' },
    })).toMatchObject({
      'nhan-don': 'Đang tạm ngừng nhận đơn · 10:00–14:00, 17:00–23:00', 'in-an': 'Nhiều nơi, qua phần mềm in',
      'tai-khoan': 'Vietcombank · số cuối 4567', 'ca-ngay': 'Sang ngày mới lúc 04:00 · Bắt buộc mở ca', 'am-thanh': 'Gõ nhẹ (không gây ồn)',
    })
  })
  it('không đọc được cài đặt in thì không đoán cách in', () => {
    expect(settingsSummaries({ ...goc, print: null })['in-an']).toBe('Cách in, mẫu hoá đơn')
  })
  it('?muc= lạ hoặc lặp thì coi như không chọn', () => {
    expect(parseSettingsSection('in-an')).toBe('in-an')
    for (const x of [undefined, '', 'khong-co', ['in-an', 'thong-tin']]) expect(parseSettingsSection(x)).toBeNull()
  })
})
