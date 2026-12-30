import { describe, expect, it } from 'vitest'
import { billDiscountError } from '@/app/print/bill/print-bill'
import { buildPreviewBill } from './preview-bill'

const now = new Date('2026-12-29T12:00:00.000Z')

describe('buildPreviewBill: bill mẫu cho trang chỉnh mẫu hoá đơn', () => {
  it('có đủ thứ chủ quán cần thấy: món tặng, giảm giá, QR, giờ ngồi; số tiền khớp nhau', () => {
    const { bill, qr } = buildPreviewBill({ name: 'Yên Garden', address: '1 Hoàng Liên', phone: '0912345678' }, now)
    const [s] = bill.sessions
    expect(bill.store).toEqual({ name: 'Yên Garden', address: '1 Hoàng Liên', phone: '0912345678' })
    expect(s.items.some((it) => it.void_type === 'gift' && it.line_total === 0)).toBe(true)
    expect(s.items.reduce((n, it) => n + it.line_total, 0)).toBe(s.subtotal)
    expect(bill.grand_discount).toBeGreaterThan(0)
    expect(bill.grand_total).toBe(s.subtotal - bill.grand_discount!)
    expect(billDiscountError(bill)).toBeNull()
    expect(qr.amount).toBe(bill.grand_total)
    expect(new Date(s.opened_at).getTime()).toBeLessThan(now.getTime())
  })

  it('mã QR mẫu không phải mã chuyển khoản thật (quét màn hình không trả tiền cho ai được)', () => {
    // Mã VietQR (EMVCo) luôn mở đầu bằng 000201.
    expect(buildPreviewBill({ name: null, address: null, phone: null }, now).qr.payload).not.toMatch(/^000201/)
  })

  it('quán chưa có địa chỉ / SĐT: ghi rõ "Quán chưa nhập", không bỏ trống', () => {
    for (const trong of [null, '   ']) {
      const { store } = buildPreviewBill({ name: 'Q', address: trong, phone: trong }, now).bill
      expect(store.address).toBe('Địa chỉ: Quán chưa nhập')
      expect(store.phone).toBe('Quán chưa nhập')
    }
  })
})
