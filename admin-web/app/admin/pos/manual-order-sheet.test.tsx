// Đặc tả hộp chọn món ở hai chỗ dùng cũ ("Thêm món tay", "Khách lẻ") — viết trước T-009.
import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { UNSURE_MESSAGE } from '@/lib/pos-add-items'
import ManualOrderSheet, { AddItemsFooter, DraftLines, MenuGrid, type PosMenuCategory } from './manual-order-sheet'

const categories: PosMenuCategory[] = [{ id: 'c1', name: 'Lẩu', items: [
  { id: 'm1', name: 'Lẩu gà', price: 250000, toppings: [], variants: [], hasVariantGroup: false },
  { id: 'm2', name: 'Bia tươi', price: 20000, toppings: [], variants: [], hasVariantGroup: true },
] }]

const render = (props: { title?: string; notice?: string } = {}) => renderToStaticMarkup(
  <ManualOrderSheet tableNumber="Bàn 3" categories={categories} busy={false} onClose={vi.fn()} onSubmit={async () => ({ ok: true })} onCloseUnsure={vi.fn()} {...props} />,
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

describe('ManualOrderSheet — gửi món', () => {
  const footer = (over: Partial<Parameters<typeof AddItemsFooter>[0]> = {}) =>
    ({ total: 40_000, error: null, pressed: null, disabled: false, onPress: vi.fn(), ...over })

  /** Nút có đúng chữ này trong cây phần tử (test chạy không có DOM nên gọi thẳng onClick). */
  const findButton = (node: ReactNode, text: string): ReactElement<{ onClick: () => void }> | undefined => {
    if (Array.isArray(node)) return node.map((n) => findButton(n, text)).find(Boolean)
    if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(node)) return undefined
    if (node.props.onClick && node.props.children === text) return node as ReactElement<{ onClick: () => void }>
    return findButton(node.props.children, text)
  }

  it('Thêm, không in gửi print=false; Thêm & in phiếu bếp gửi print=true', () => {
    const props = footer()
    findButton(AddItemsFooter(props), 'Thêm, không in')!.props.onClick()
    expect(props.onPress).toHaveBeenLastCalledWith(false)
    findButton(AddItemsFooter(props), 'Thêm & in phiếu bếp')!.props.onClick()
    expect(props.onPress).toHaveBeenLastCalledWith(true)
  })

  it('câu lỗi nằm ở chân hộp (role="alert"), hai nút vẫn bấm được', () => {
    const html = renderToStaticMarkup(<AddItemsFooter {...footer({ error: UNSURE_MESSAGE })} />)
    expect(html).toContain('role="alert"')
    expect(html).toContain('Chưa rõ món đã lưu hay chưa. Bấm lại để kiểm tra, không tạo trùng.')
    expect(html).not.toContain('disabled=""')
    expect(renderToStaticMarkup(<AddItemsFooter {...footer()} />)).not.toContain('role="alert"')
  })

  it('đang gửi: nút vừa bấm quay, nút kia khoá', () => {
    const html = renderToStaticMarkup(<AddItemsFooter {...footer({ pressed: 'print' })} />)
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Thêm, không in/)
    expect(html).toMatch(/<button[^>]*aria-busy="true"[^>]*>(?:(?!<\/button>).)*Thêm &amp; in phiếu bếp/)
  })

  it('giỏ khoá: ô món và nút tăng / bớt đều khoá', () => {
    const line = { lineId: 'l1', menu_item_id: 'm1', name: 'Lẩu gà', quantity: 2, unitPrice: 250_000, topping_ids: [], variant_id: null, note: null }
    const view = (locked: boolean) => renderToStaticMarkup(
      <>
        <MenuGrid items={categories[0].items.slice(0, 1)} locked={locked} onPick={vi.fn()} />
        <DraftLines lines={[line]} locked={locked} unavailable={[]} onChangeQuantity={vi.fn()} />
      </>,
    )
    expect(view(true).match(/<button[^>]*disabled=""/g)).toHaveLength(3)
    expect(view(false)).not.toContain('disabled=""')
  })
})
