import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { SessionOrderItem } from '@/lib/actions/table-session'
import { VOID_REASONS } from '@/lib/pos-bill-history'
import VoidRequestForm, { VoidRequestView } from './void-request-form'

vi.mock('@/lib/actions/void-requests', () => ({ requestItemVoid: vi.fn() }))

const item: SessionOrderItem = {
  id: 'i1', name: 'Bia hơi', price: 20000, quantity: 5,
  toppings: [], void_type: null, void_reason: null, voided_at: null, is_gift: false,
}

const render = (quantity: number) => renderToStaticMarkup(
  <VoidRequestForm item={{ ...item, quantity }} onSaved={vi.fn()} onSavingChange={vi.fn()} />,
)

const view = (patch: Partial<Parameters<typeof VoidRequestView>[0]> = {}) => renderToStaticMarkup(
  <VoidRequestView
    max={5} quantity={5} choice="Hết đồ" note="" error={null} sending={false}
    onQuantity={vi.fn()} onChoose={vi.fn()} onNote={vi.fn()} onSubmit={vi.fn()} {...patch}
  />,
)

const submitButton = (html: string) =>
  html.match(/<button[^>]*>(?:(?!<\/button>).)*Gửi xin huỷ/)?.[0].split('>')[0] ?? ''

describe('VoidRequestForm', () => {
  it('mặc định xin cả dòng, đủ lý do, chưa chọn lý do thì nút Gửi khoá', () => {
    const html = render(5)
    expect(html).toContain('>5</output>')
    for (const r of [...VOID_REASONS, 'Lý do khác…']) expect(html).toContain(r)
    expect(html).not.toContain('aria-pressed="true"')
    expect(submitButton(html)).toContain('disabled=""')
  })

  it('dòng 1 món thì không có bộ chỉnh số lượng', () => {
    expect(render(1)).not.toContain('Bớt số lượng')
    expect(render(2)).toContain('Bớt số lượng')
  })

  it('bộ chỉnh chặn ở 1 và ở số trên dòng', () => {
    const locked = (html: string, label: string) =>
      (html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))?.[0] ?? '').includes('disabled=""')
    expect(locked(view(), 'Thêm số lượng')).toBe(true)
    expect(locked(view(), 'Bớt số lượng')).toBe(false)
    expect(locked(view({ quantity: 1 }), 'Bớt số lượng')).toBe(true)
    expect(locked(view({ quantity: 1 }), 'Thêm số lượng')).toBe(false)
  })

  it('chọn lý do rồi thì nút Gửi mở; "Lý do khác" còn trống thì vẫn khoá', () => {
    expect(submitButton(view())).not.toContain('disabled=""')
    expect(submitButton(view({ choice: 'Lý do khác', note: '  ' }))).toContain('disabled=""')
  })

  it('lỗi hiện trong form, giữ số lượng và lý do đã chọn', () => {
    const html = view({ quantity: 2, error: 'Bill này không còn được điều chỉnh' })
    expect(html).toContain('Bill này không còn được điều chỉnh')
    expect(html).toContain('>2</output>')
    expect(html).toContain('aria-pressed="true"')
  })

  it('đang gửi: khoá lý do và bộ chỉnh, nút báo bận', () => {
    const html = view({ sending: true, quantity: 2 })
    expect(submitButton(html)).toContain('aria-busy="true"')
    expect(html.match(/disabled=""/g)!.length).toBeGreaterThanOrEqual(VOID_REASONS.length + 3)
  })
})
