// Đặc tả hộp chọn món ở hai chỗ dùng cũ ("Thêm món tay", "Khách lẻ") — viết trước T-009.
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import ManualOrderSheet, { type PosMenuCategory } from './manual-order-sheet'

const categories: PosMenuCategory[] = [{ id: 'c1', name: 'Lẩu', items: [
  { id: 'm1', name: 'Lẩu gà', price: 250000, toppings: [], variants: [], hasVariantGroup: false },
  { id: 'm2', name: 'Bia tươi', price: 20000, toppings: [], variants: [], hasVariantGroup: true },
] }]

const render = (props: { title?: string; notice?: string } = {}) => renderToStaticMarkup(
  <ManualOrderSheet tableNumber="Bàn 3" categories={categories} busy={false} onClose={vi.fn()} onSubmit={async () => true} {...props} />,
)

describe('ManualOrderSheet — hai chỗ dùng cũ', () => {
  it('Thêm món tay: tiêu đề, mô tả, tạm tính 0 và hai nút đang khoá', () => {
    const html = render()
    expect(html).toContain('Thêm món tay · Bàn 3')
    expect(html).toContain('Món thêm thẳng vào bill. Chọn có in phiếu bếp hay không ở nút bên dưới.')
    expect(html).toContain('Tạm tính')
    expect(html).toContain('>0đ<')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Thêm, không in/)
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Thêm &amp; in phiếu bếp/)
    expect(html).not.toContain('không báo bếp')
    expect(html).not.toContain('không gửi thông báo bếp')
    expect(html).not.toContain('<textarea')
  })

  it('Khách lẻ: đổi tiêu đề, hiện dòng nhắc; món hết lựa chọn bị khoá', () => {
    const html = render({ title: 'Khách lẻ · Bàn 3', notice: 'Bàn này có khách đặt lúc 18:00.' })
    expect(html).toContain('Khách lẻ · Bàn 3')
    expect(html).not.toContain('Thêm món tay')
    expect(html).toContain('Bàn này có khách đặt lúc 18:00.')
    expect(html).toContain('Tạm hết lựa chọn')
  })
})

describe('ManualOrderSheet — chế độ đặt bàn', () => {
  it('giữ một nút lưu, không có hai nút thêm món', () => {
    const html = renderToStaticMarkup(
      <ManualOrderSheet tableNumber="Bàn 3" categories={categories} busy={false} onClose={vi.fn()}
        preorder={{ initialLines: [], initialNote: '', onSave: async () => ({ ok: true }), onClear: async () => ({ ok: true }) }} />,
    )
    expect(html).toContain('Lưu món đặt trước')
    expect(html).not.toContain('Thêm, không in')
    expect(html).not.toContain('in phiếu bếp')
  })
})
