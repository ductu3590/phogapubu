import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadVoidSlip } from './load-void-slip'

const raw = (over: Record<string, unknown> = {}) => ({
  store_id: 'store-1', event_key: 'item:i1:1767000000.123456', table_label: 'Bàn 5', item_name: 'Lạc rang', toppings: ['Tỏi ớt'],
  quantity: 1, reason: 'Hết hàng', requested_by_name: 'Lan', decided_by_name: 'Thu', at: '2026-12-29T03:05:00+00:00', menu_item_id: 'm1', ...over,
})
const run = (res: { data: unknown; error: { message: string; code?: string } | null }, changeId: string | null = null) => {
  const rpc = vi.fn(async () => res)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { rpc, out: loadVoidSlip({ rpc } as any, 'store-1', 'i1', changeId) }
}

describe('loadVoidSlip', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })

  it('gọi get_void_slip với đúng món và lần sửa, trả dữ liệu phiếu', async () => {
    const { rpc, out } = run({ data: raw(), error: null }, 'c1')
    expect(await out).toEqual({
      ok: true,
      slip: {
        eventKey: 'item:i1:1767000000.123456', menuItemId: 'm1', tableLabel: 'Bàn 5', itemName: 'Lạc rang', toppings: ['Tỏi ớt'],
        quantity: 1, reason: 'Hết hàng', requestedByName: 'Lan', decidedByName: 'Thu', at: '2026-12-29T03:05:00+00:00',
      },
    })
    expect(rpc).toHaveBeenCalledWith('get_void_slip', { p_order_item_id: 'i1', p_change_id: 'c1' })
  })

  it('phiếu của quán khác hoặc không có dữ liệu: lỗi vĩnh viễn', async () => {
    for (const data of [raw({ store_id: 'store-2' }), null]) {
      expect(await run({ data, error: null }).out).toEqual({ ok: false, error: 'Không tìm thấy phiếu huỷ của quán này.' })
    }
  })

  it('hàm SQL từ chối: giữ câu tiếng Việt, lỗi vĩnh viễn', async () => {
    expect(await run({ data: null, error: { code: 'P0001', message: 'Món này chưa bị bỏ, không có phiếu huỷ' } }).out)
      .toEqual({ ok: false, error: 'Món này chưa bị bỏ, không có phiếu huỷ' })
  })

  it('lỗi mạng / DB: lỗi tạm thời, không lộ lỗi kỹ thuật', async () => {
    expect(await run({ data: null, error: { code: '', message: 'TypeError: fetch failed' } }).out)
      .toEqual({ ok: false, error: 'Không đọc được phiếu huỷ món, thử lại', transient: true })
  })
})
