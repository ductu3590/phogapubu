import { describe, expect, it } from 'vitest'
import { isPlaceholderName, parseRealName } from './real-name'

describe('isPlaceholderName', () => {
  it.each([
    null, '', '   ', 'Nhân viên 1', 'nhân viên 02', 'Nhan vien 1', 'NV1', 'nv 2', 'NV-03', 'Nhân viên', 'Nhân viên A', 'Phục vụ 1',
    'Nhân viên phục vụ', 'Thu ngân', 'Thu ngân 2', 'Quản lý', 'POS', 'Admin', 'yg-nv1@mevo.vn', '123', 'Nhân viên số 3',
    'Nhân viên 1'.normalize('NFD'),
  ])('%j phải hỏi lại', (name) => expect(isPlaceholderName(name)).toBe(true))

  it.each(['Nguyễn Văn An', 'Lan', 'Vy', 'Phúc Vũ', 'Lý Văn Quân', 'Chu Quang Minh', 'Thu Ngân Hà', 'Nhân viên Lan', 'Lan 2', 'So Thị Mai'])(
    '%j là tên người', (name) => expect(isPlaceholderName(name)).toBe(false))

  it('trùng tên đăng nhập thì chưa phải tên', () => {
    expect(isPlaceholderName('yg-nv1', 'yg-nv1@mevo.vn')).toBe(true)
  })
})

describe('parseRealName', () => {
  it('gộp dấu cách thừa', () => expect(parseRealName('  Trần  Thị   Lan ')).toEqual({ ok: true, name: 'Trần Thị Lan' }))
  it('từ chối để trống, quá dài, tên tạm', () => {
    for (const bad of ['', 'x'.repeat(61), 'NV1', undefined]) expect(parseRealName(bad).ok).toBe(false)
  })
})
