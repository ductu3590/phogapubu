import { describe, expect, it } from 'vitest'
import { createCartRequest, mergeDraftLine } from './order-draft'
import type { PreorderDraftLine } from './reservation-preorder-draft'

const line = (over: Partial<PreorderDraftLine> = {}): PreorderDraftLine => ({
  lineId: 'a', menu_item_id: 'm1', name: 'Lẩu gà', quantity: 1, unitPrice: 100, variant_id: 'v1', topping_ids: ['t1', 't2'], note: null, ...over,
})

describe('mergeDraftLine', () => {
  const other = line({ lineId: 'b', menu_item_id: 'm2' })

  it('trùng món, lựa chọn, ghi chú, tập topping (khác thứ tự): cộng số lượng, giữ lineId và vị trí, lấy giá mới', () => {
    const result = mergeDraftLine([line(), other], line({ lineId: 'moi', quantity: 2, unitPrice: 120, topping_ids: ['t2', 't1'], note: '' }))
    expect(result).toHaveLength(2)
    expect(result[0]).toMatchObject({ lineId: 'a', quantity: 3, unitPrice: 120 })
    expect(result[1]).toEqual(other)
  })

  it.each([
    ['món', { menu_item_id: 'm9' }],
    ['lựa chọn', { variant_id: 'v2' }],
    ['không lựa chọn', { variant_id: null }],
    ['ghi chú', { note: 'ít cay' }],
    ['topping', { topping_ids: ['t1'] }],
  ])('khác %s: thêm dòng ở cuối', (_label, over) => {
    const added = line({ lineId: 'moi', ...over })
    expect(mergeDraftLine([line(), other], added)).toEqual([line(), other, added])
  })

  it('có trần 99: 98 + 3 → 99; không trần thì cộng thẳng', () => {
    expect(mergeDraftLine([line({ quantity: 98 })], line({ quantity: 3 }), 99)[0].quantity).toBe(99)
    expect(mergeDraftLine([line({ quantity: 98 })], line({ quantity: 3 }))[0].quantity).toBe(101)
  })

  it('giỏ cũ đã có dòng trùng: chỉ cộng vào dòng đầu, không gộp các dòng cũ', () => {
    const result = mergeDraftLine([line(), line({ lineId: 'b' })], line({ lineId: 'moi' }))
    expect(result.map((row) => [row.lineId, row.quantity])).toEqual([['a', 2], ['b', 1]])
  })
})

describe('createCartRequest', () => {
  it('gửi lại dùng cùng mã; giỏ đổi mới đổi mã', () => {
    let n = 0
    const cart = createCartRequest(() => `id-${++n}`)
    expect(cart.id()).toBe('id-1')
    expect(cart.id()).toBe('id-1') // gửi lại sau mất mạng, kể cả bằng nút kia: cùng mã
    cart.changed()
    expect(cart.id()).toBe('id-2')
  })
})
