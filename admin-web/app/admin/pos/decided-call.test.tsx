import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { SessionOrderRow } from '@/lib/actions/table-session'
import { DecidedCall } from './bill-panel'

const order = {
  id: 'o1', status: 'confirmed', created_at: '2026-12-28T11:00:00Z', total_amount: 40000, order_source: 'staff', created_by_name: 'Lan',
  payment_received_at: null, items: [{ id: 'i1', name: 'Bia hơi', quantity: 2, void_type: null }, { id: 'i2', name: 'Gà nướng', quantity: 1, void_type: 'cancelled' }],
} as unknown as SessionOrderRow
const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')

describe('DecidedCall — lịch sử duyệt ở tab Lượt gọi', () => {
  it('đã duyệt: ai gọi, món gì, ai duyệt lúc nào', () => {
    const t = text(renderToStaticMarkup(<DecidedCall order={order} label="Lượt #01" decision={{ kind: 'approved', at: '2026-12-28T11:02:00Z', by: 'Hoa' }} />))
    expect(t).toContain('Lượt #01 · 18:00')
    expect(t).toContain('NV: Lan')
    expect(t).toContain('2x Bia hơi, 1x Gà nướng (đã bỏ)')
    expect(t).toContain('Đã duyệt lúc 18:02 · Hoa')
  })
  it('đã từ chối: có người từ chối và lý do', () => {
    const rejected = { ...order, status: 'cancelled', rejection_reason_code: 'out_of_stock', rejection_reason_note: null }
    const t = text(renderToStaticMarkup(<DecidedCall order={rejected} label="Lượt #02" decision={{ kind: 'rejected', at: '2026-12-28T11:03:00Z', by: 'Hoa' }} />))
    expect(t).toContain('Đã từ chối lúc 18:03 · Hoa · Hết đồ')
  })
  it('thiếu giờ và người (DB cũ) thì chỉ ghi kết quả', () => {
    const t = text(renderToStaticMarkup(<DecidedCall order={order} label="Lượt #01" decision={{ kind: 'approved', at: null, by: null }} />))
    expect(t).toContain('Đã duyệt')
    expect(t).not.toContain('lúc')
  })
})
