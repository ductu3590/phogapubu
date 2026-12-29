import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { SessionOrderItem } from '@/lib/actions/table-session'
import { GIFT_REASONS, VOID_REASONS } from '@/lib/pos-bill-history'
import VoidReasonDialog, { VoidReasonView } from './void-reason-dialog'

const item: SessionOrderItem = {
  id: 'i1', name: 'Lạc rang', price: 20000, quantity: 1,
  toppings: [], void_type: null, void_reason: null, voided_at: null, is_gift: false,
}

const render = (type: 'cancelled' | 'gift') =>
  renderToStaticMarkup(<VoidReasonDialog item={item} type={type} busy={false} onClose={vi.fn()} onSubmit={async () => ({ ok: true })} />)

/** Nút gửi (chữ đúng bằng nhãn) đang khoá. */
const lockedButton = (label: string) => new RegExp(`<button[^>]*disabled=""[^>]*><span[^>]*>${label}</span></button>`)

describe('VoidReasonDialog', () => {
  it('bỏ món: đủ lý do, nút Bỏ món khoá, chưa có ô gõ', () => {
    const html = render('cancelled')
    expect(html).toContain('Bỏ món: Lạc rang ×1')
    for (const r of [...VOID_REASONS, 'Lý do khác…']) expect(html).toContain(r)
    expect(html).toContain('aria-pressed="false"')
    expect(html).not.toContain('aria-pressed="true"')
    expect(html).toMatch(lockedButton('Bỏ món'))
    expect(html).toMatch(lockedButton('Bỏ &amp; in phiếu huỷ'))
    expect(html).not.toContain('<input')
  })

  it('tặng món: lý do tặng, nút Tặng món, không có nút in', () => {
    const html = render('gift')
    expect(html).toContain('Tặng món: Lạc rang ×1')
    for (const r of [...GIFT_REASONS, 'Lý do khác…']) expect(html).toContain(r)
    expect(html).not.toContain('Hết đồ')
    expect(html).toMatch(lockedButton('Tặng món'))
    expect(html).not.toContain('phiếu huỷ')
  })
})

describe('VoidReasonView khi lưu không được', () => {
  const view = (error: string | null, sending: 'silent' | 'print' | null = null) => renderToStaticMarkup(
    <VoidReasonView item={item} type="cancelled" choice="Hết đồ" note="" error={error} sending={sending} busy={sending !== null}
      onChoose={vi.fn()} onNote={vi.fn()} onSubmit={vi.fn()} onClose={vi.fn()} />,
  )

  it('câu lỗi nằm trong hộp (role="alert"), lý do đã chọn vẫn giữ', () => {
    const html = view('Bill này không còn được điều chỉnh')
    expect(html).toMatch(/<dialog[^]*<p role="alert"[^>]*>Bill này không còn được điều chỉnh<\/p>[^]*<\/dialog>/)
    expect(html).toMatch(/aria-pressed="true"[^>]*><span[^>]*>Hết đồ</)
  })

  it('không lỗi thì không có hộp báo', () => {
    expect(view(null)).not.toContain('role="alert"')
  })

  it('đang lưu: nút vừa bấm quay, nút kia khoá', () => {
    expect(view(null)).not.toMatch(lockedButton('Bỏ &amp; in phiếu huỷ'))
    expect(view(null, 'silent')).toMatch(lockedButton('Bỏ &amp; in phiếu huỷ'))
    expect(view(null, 'silent')).toMatch(/aria-busy="true"[^>]*>(?:(?!<\/button>)[^])*Bỏ món</)
    expect(view(null, 'print')).toMatch(lockedButton('Bỏ món'))
    expect(view(null, 'print')).toMatch(/aria-busy="true"[^>]*>(?:(?!<\/button>)[^])*Bỏ &amp; in phiếu huỷ</)
  })
})
