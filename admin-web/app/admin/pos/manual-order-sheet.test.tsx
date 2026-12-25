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
  it('Thêm món tay: tiêu đề, mô tả, tạm tính 0 và nút thêm đang khoá', () => {
    const html = render()
    expect(html).toContain('Thêm món tay · Bàn 3')
    expect(html).toContain('Món chỉ bổ sung vào bill, không gửi thông báo bếp.')
    expect(html).toContain('Tạm tính')
    expect(html).toContain('>0đ<')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Thêm vào bill · không báo bếp/)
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
