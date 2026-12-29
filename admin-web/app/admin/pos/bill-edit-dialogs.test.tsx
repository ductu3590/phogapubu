import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionOrderItem } from '@/lib/actions/table-session'

// Test chạy không có DOM nên không bấm được: giả trạng thái của hook để xem hộp vẽ câu lỗi ra sao.
const edit = vi.hoisted(() => ({ error: null as string | null, sending: false, clearError: vi.fn(), run: vi.fn(), close: vi.fn() }))
vi.mock('./use-bill-edit', () => ({ useBillEdit: () => edit }))

const { QtyDialog, QtyDialogButtons } = await import('./bill-panel')
const { default: DiscountDialog } = await import('./discount-dialog')

const item: SessionOrderItem = {
  id: 'i1', name: 'Lạc rang', price: 20000, quantity: 2,
  toppings: [], void_type: null, void_reason: null, voided_at: null, is_gift: false,
}
const ok = async () => ({ ok: true as const })

describe.each([
  ['QtyDialog', () => renderToStaticMarkup(<QtyDialog item={item} busy={false} onClose={vi.fn()} onSubmit={ok} />)],
  ['DiscountDialog', () => renderToStaticMarkup(<DiscountDialog current={{ type: 'percent', value: 10 }} subtotals={[155_000]} busy={false} onClose={vi.fn()} onSave={ok} />)],
])('%s', (_name, render) => {
  beforeEach(() => { edit.error = null; edit.sending = false })

  it('server từ chối: câu lỗi nằm trong hộp (role="alert")', () => {
    edit.error = 'Bill này không còn được điều chỉnh'
    expect(render()).toMatch(/<dialog[^]*<p role="alert"[^>]*>Bill này không còn được điều chỉnh<\/p>[^]*<\/dialog>/)
  })

  it('không lỗi thì không có hộp báo', () => {
    expect(render()).not.toContain('role="alert"')
  })

  it('đang lưu: ô nhập khoá', () => {
    edit.sending = true
    expect(render()).toMatch(/<input[^>]*disabled=""/)
  })
})

describe('nút in phiếu huỷ ở hộp Số lượng', () => {
  const buttons = (qty: number) => renderToStaticMarkup(
    <QtyDialogButtons cut={qty < 5} ready sending={null} busy={false} onSubmit={vi.fn()} />,
  )
  it('chỉ có khi giảm', () => {
    expect(buttons(3)).toContain('Lưu &amp; in phiếu huỷ')
    for (const qty of [5, 7]) {
      expect(buttons(qty)).toContain('Lưu số lượng')
      expect(buttons(qty)).not.toContain('phiếu huỷ')
    }
  })
  it('hộp vừa mở (chưa đổi số) không có nút in', () => {
    edit.error = null
    edit.sending = false
    expect(renderToStaticMarkup(<QtyDialog item={item} busy={false} onClose={vi.fn()} onSubmit={ok} />)).not.toContain('phiếu huỷ')
  })
})
