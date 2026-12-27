import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { frameFailed, printInPlace } from './print-in-place'

// Môi trường node không có DOM: dựng iframe giả đủ cho printInPlace.
function fakeFrame(contentDocument: object | null) {
  const listeners: Record<string, () => void> = {}
  const win = { addEventListener: vi.fn() }
  const touched = vi.fn()
  const frame = {
    style: {}, setAttribute: vi.fn(), remove: vi.fn(), contentDocument,
    addEventListener: (name: string, fn: () => void) => { listeners[name] = fn },
    get contentWindow() { touched(); return win },
  }
  vi.stubGlobal('document', { createElement: () => frame, body: { appendChild: vi.fn() } })
  return { frame, win, touched, load: () => listeners.load() }
}

describe('printInPlace', () => {
  const alert = vi.fn()
  beforeEach(() => {
    vi.useFakeTimers()
    alert.mockClear()
    vi.stubGlobal('window', { alert })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('frameFailed: không đọc được tài liệu trong khung là hỏng', () => {
    expect(frameFailed({ contentDocument: null })).toBe(true)
    expect(frameFailed({ contentDocument: {} as Document })).toBe(false)
  })

  it('khung nạp hỏng: gỡ khung, báo một lần, không chạm contentWindow', () => {
    const f = fakeFrame(null)
    printInPlace('/print/order?id=o1')
    f.load()
    expect(alert.mock.calls).toEqual([['Không tải được phiếu in. Kiểm tra mạng rồi bấm In lại.']])
    expect(f.frame.remove).toHaveBeenCalledTimes(1)
    expect(f.touched).not.toHaveBeenCalled()
  })

  it('khung nạp được: chờ afterprint, không báo gì', () => {
    const f = fakeFrame({})
    printInPlace('/print/order?id=o1')
    f.load()
    expect(f.win.addEventListener).toHaveBeenCalledWith('afterprint', expect.any(Function))
    expect(alert).not.toHaveBeenCalled()
    expect(f.frame.remove).not.toHaveBeenCalled()
  })
})
