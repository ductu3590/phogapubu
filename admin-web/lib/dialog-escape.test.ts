import { describe, expect, it } from 'vitest'
import { bringToTop, escapeKeyAction, topOpen } from './dialog-escape'

const press = (patch: object = {}) => ({ key: 'Escape', repeat: false, isComposing: false, keyCode: 27, defaultPrevented: false, target: null, ...patch })

describe('Esc ở hộp thoại', () => {
  it('mỗi lần bấm chạy đúng một lần và chặn trình duyệt tự đóng', () => {
    expect(escapeKeyAction(press(), true)).toBe('run')
  })
  it('giữ phím: chỉ lần đầu chạy, các lần lặp vẫn bị chặn', () => {
    expect(escapeKeyAction(press({ repeat: true }), true)).toBe('block')
  })
  it('Esc huỷ chữ đang gõ dở (bộ gõ tiếng Việt) không đóng gì, cả khi trình duyệt chỉ báo bằng keyCode 229', () => {
    expect(escapeKeyAction(press({ isComposing: true }), true)).toBe('block')
    expect(escapeKeyAction(press({ keyCode: 229 }), true)).toBe('block')
  })
  it('không phải hộp trên cùng, đã có nơi khác xử lý, hay phím khác thì bỏ qua', () => {
    expect(escapeKeyAction(press(), false)).toBe('ignore')
    expect(escapeKeyAction(press({ defaultPrevented: true }), true)).toBe('ignore')
    expect(escapeKeyAction(press({ key: 'Enter' }), true)).toBe('ignore')
  })
  it('ô tìm đang có chữ: để trình duyệt xoá chữ trước, bấm lần nữa mới đóng', () => {
    const search = (value: string) => press({ target: { type: 'search', value } })
    expect(escapeKeyAction(search('bia'), true)).toBe('ignore')
    expect(escapeKeyAction(search(''), true)).toBe('run')
    expect(escapeKeyAction(press({ target: { type: 'text', value: 'bia' } }), true)).toBe('run')
  })
})

describe('hộp trên cùng', () => {
  it('là hộp mở sau cùng còn đang mở và còn trong trang; mở lại thì lên trên', () => {
    const a = { open: true, isConnected: true }
    const b = { open: true, isConnected: true }
    const stack: typeof a[] = []
    expect(topOpen(stack)).toBeUndefined()
    bringToTop(stack, a)
    bringToTop(stack, b)
    expect(topOpen(stack)).toBe(b)
    b.open = false
    expect(topOpen(stack)).toBe(a)
    b.open = true
    bringToTop(stack, a)
    expect(topOpen(stack)).toBe(a)
    expect(stack).toHaveLength(2)
    a.isConnected = false // gỡ khỏi trang lúc đang mở
    expect(topOpen(stack)).toBe(b)
    bringToTop(stack, b)
    expect(stack).toEqual([b])
  })
})
