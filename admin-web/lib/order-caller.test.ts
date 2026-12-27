import { describe, expect, it } from 'vitest'
import { orderCallerLabel } from './order-caller'

describe('orderCallerLabel', () => {
  it('có tên thì kèm vai người gọi', () => {
    expect(orderCallerLabel('staff', 'Lan')).toBe('NV: Lan')
    expect(orderCallerLabel('pos', 'Hùng')).toBe('Thu ngân: Hùng')
  })

  it('thiếu tên (DB cũ, chưa đặt tên) thì dùng nhãn cũ', () => {
    for (const none of [null, undefined, '  ']) {
      expect(orderCallerLabel('staff', none)).toBe('NV đặt hộ')
      expect(orderCallerLabel('pos', none)).toBe('Thu ngân ghi tay')
    }
  })

  it('đặt trước và khách tự gọi không kèm tên', () => {
    expect(orderCallerLabel('reservation_preorder', 'Lan')).toBe('Đặt trước')
    expect(orderCallerLabel('customer_zalo', null)).toBe('QR khách tại bàn')
    expect(orderCallerLabel('customer_zalo', null, 'Khách tự gọi')).toBe('Khách tự gọi')
  })
})
