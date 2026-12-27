import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { SessionOrderItem } from '@/lib/actions/table-session'
import { GIFT_REASONS, VOID_REASONS } from '@/lib/pos-bill-history'
import VoidReasonDialog from './void-reason-dialog'

const item: SessionOrderItem = {
  id: 'i1', name: 'Lạc rang', price: 20000, quantity: 1,
  toppings: [], void_type: null, void_reason: null, voided_at: null, is_gift: false,
}

const render = (type: 'cancelled' | 'gift') =>
  renderToStaticMarkup(<VoidReasonDialog item={item} type={type} busy={false} onClose={vi.fn()} onSubmit={async () => true} />)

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
    expect(html).not.toContain('<input')
  })

  it('tặng món: lý do tặng, nút Tặng món', () => {
    const html = render('gift')
    expect(html).toContain('Tặng món: Lạc rang ×1')
    for (const r of [...GIFT_REASONS, 'Lý do khác…']) expect(html).toContain(r)
    expect(html).not.toContain('Hết đồ')
    expect(html).toMatch(lockedButton('Tặng món'))
  })
})
