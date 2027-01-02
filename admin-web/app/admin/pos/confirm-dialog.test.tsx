import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import ConfirmDialog from './confirm-dialog'

describe('ConfirmDialog', () => {
  it('hiện tiêu đề, mô tả, nút Huỷ và nút xác nhận', () => {
    const html = renderToStaticMarkup(
      <ConfirmDialog open title="Bàn 16 có khách đặt lúc 21:00" description="Từ 20:00 khách không tự gọi món qua QR được." confirmLabel="Vẫn chuyển" busy={false} onConfirm={vi.fn()} onCancel={vi.fn()} />,
    )
    expect(html).toContain('Bàn 16 có khách đặt lúc 21:00')
    expect(html).toContain('Từ 20:00 khách không tự gọi món qua QR được.')
    expect(html).toContain('Huỷ')
    expect(html).toContain('Vẫn chuyển')
  })

  it('đang chạy: khoá nút Huỷ và nút xác nhận báo bận', () => {
    const html = renderToStaticMarkup(
      <ConfirmDialog open title="Bỏ bàn Bàn 5?" confirmLabel="Bỏ bàn" tone="danger" busy onConfirm={vi.fn()} onCancel={vi.fn()} />,
    )
    expect(html).toMatch(/<button[^>]*disabled[^>]*>(?:(?!<\/button>).)*Huỷ/)
    expect(html).toContain('aria-busy="true"')
  })
})

describe('ConfirmDialog khi đang xử lý', () => {
  // ConfirmDialog không dùng hook nên gọi thẳng như hàm để lấy cây element (không cần DOM).
  const dialogOf = (busy: boolean, onConfirm: () => void, onCancel: () => void) => {
    const el = ConfirmDialog({ open: true, title: 'T', confirmLabel: 'Xác nhận', busy, onConfirm, onCancel }) as ReactElement<{
      onClose: () => void
      dismissible: boolean
      footer: ReactElement<{ children: ReactElement<{ onClick: () => void }>[] }>
    }>
    const [cancelBtn, confirmBtn] = el.props.footer.props.children
    return { el, cancelBtn, confirmBtn }
  }

  it('busy: đóng bằng X / Esc / nền (onClose) và nút xác nhận đều không gọi gì', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    const { el, confirmBtn } = dialogOf(true, onConfirm, onCancel)
    expect(el.props.dismissible).toBe(false)
    el.props.onClose()
    confirmBtn.props.onClick()
    expect(onCancel).not.toHaveBeenCalled()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('confirmDisabled (vd. A04 số tiền đã cũ): nút xác nhận bị khoá và không gọi onConfirm; Huỷ vẫn đóng được', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    const el = ConfirmDialog({ open: true, title: 'T', confirmLabel: 'Đã nhận tiền', busy: false, confirmDisabled: true, onConfirm, onCancel }) as ReactElement<{
      onClose: () => void
      footer: ReactElement<{ children: ReactElement<{ onClick: () => void; disabled?: boolean }>[] }>
    }>
    const [, confirmBtn] = el.props.footer.props.children
    expect(confirmBtn.props.disabled).toBe(true)
    confirmBtn.props.onClick()
    expect(onConfirm).not.toHaveBeenCalled()
    el.props.onClose()
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('không busy: onClose gọi onCancel, nút xác nhận gọi onConfirm', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    const { el, confirmBtn } = dialogOf(false, onConfirm, onCancel)
    el.props.onClose()
    confirmBtn.props.onClick()
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
})
