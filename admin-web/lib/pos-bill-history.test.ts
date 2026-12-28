import { describe, expect, it, vi } from 'vitest'
import { billHistory, GIFT_REASONS, rejectReasonLabel, resolveReason, saveBillEdit, BILL_EDIT_CONNECTION_ERROR, tableCalls, VOID_REASONS } from './pos-bill-history'

const s = (id: string, orders: { id: string; created_at: string; status?: string }[], rejected: { id: string; created_at: string; rejection_reason_code?: string | null; rejection_reason_note?: string | null }[] = []) => ({
  session_id: id,
  orders: orders.map((o) => ({ status: 'confirmed', ...o })),
  rejected_orders: rejected.map((o) => ({ status: 'cancelled', ...o })),
})

describe('billHistory — tab Lịch sử ghi ĐẦY ĐỦ, kể cả lượt bị từ chối', () => {
  it('gộp lượt thường + lượt bị từ chối, mới nhất trên cùng', () => {
    const rows = billHistory([s('s1', [{ id: 'a', created_at: '2026-10-05T10:00:00Z' }], [{ id: 'r', created_at: '2026-10-05T10:30:00Z', rejection_reason_code: 'out_of_stock' }])])
    expect(rows.map((r) => r.o.id)).toEqual(['r', 'a'])
    expect(rows[0].rejected).toBe(true)
    expect(rows[1].rejected).toBe(false)
  })
  it('phiên cũ chưa có trường rejected_orders (server trước mig 089) vẫn chạy', () => {
    const rows = billHistory([{ session_id: 's1', orders: [{ id: 'a', status: 'confirmed', created_at: '2026-10-05T10:00:00Z' }] }])
    expect(rows).toHaveLength(1)
  })
})

describe('rejectReasonLabel — cùng chữ với hộp chọn lý do từ chối', () => {
  it('mã chuẩn', () => {
    expect(rejectReasonLabel('out_of_stock', null)).toBe('Hết đồ')
    expect(rejectReasonLabel('customer_requested', null)).toBe('Khách yêu cầu huỷ')
  })
  it('lý do khác lấy nội dung tự nhập', () => {
    expect(rejectReasonLabel('other', ' Bàn đổi ý ')).toBe('Bàn đổi ý')
    expect(rejectReasonLabel('other', null)).toBe('Lý do khác')
    expect(rejectReasonLabel(null, null)).toBeNull()
  })
})

describe('lý do bỏ / tặng món', () => {
  it('danh sách lý do bấm sẵn', () => {
    expect(VOID_REASONS).toEqual(['Hết đồ', 'Khách đổi ý', 'Khách gọi nhầm', 'Nhân viên bấm nhầm', 'Lâu quá, khách không đợi'])
    expect(GIFT_REASONS).toEqual(['Khách quen', 'Món ra chậm', 'Món lỗi', 'Sinh nhật'])
  })
  it('resolveReason: chưa chọn / lý do khác để trống thì null', () => {
    expect(resolveReason(null, '')).toBeNull()
    expect(resolveReason('Hết đồ', '')).toBe('Hết đồ')
    expect(resolveReason('Lý do khác', '  ')).toBeNull()
    expect(resolveReason('Lý do khác', ' khách dị ứng ')).toBe('khách dị ứng')
  })
})

describe('saveBillEdit — kết quả sửa bill', () => {
  it('server từ chối: trả nguyên câu của server, không tải lại', async () => {
    const reload = vi.fn()
    await expect(saveBillEdit(async () => ({ ok: false, error: 'Món đã được điều chỉnh, hãy khôi phục trước' }), reload))
      .resolves.toEqual({ ok: false, error: 'Món đã được điều chỉnh, hãy khôi phục trước' })
    expect(reload).not.toHaveBeenCalled()
  })

  it('mất mạng lúc gửi: trả câu lỗi kết nối', async () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(saveBillEdit(async () => { throw new Error('net') })).resolves.toEqual({ ok: false, error: BILL_EDIT_CONNECTION_ERROR })
    expect(BILL_EDIT_CONNECTION_ERROR).toBe('Lỗi kết nối. Kiểm tra lại bill trước khi thao tác tiếp.')
    log.mockRestore()
  })

  it('đã lưu mà tải lại lỗi: vẫn là đã lưu, lỗi được ghi log', async () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const err = new Error('reload')
    await expect(saveBillEdit(async () => ({ ok: true }), async () => { throw err })).resolves.toEqual({ ok: true })
    expect(log).toHaveBeenCalledWith(err)
    log.mockRestore()
  })
})

describe('tableCalls — tab Lượt gọi', () => {
  const o = (id: string, at: string, over: Record<string, unknown> = {}) =>
    ({ id, created_at: `2026-12-28T${at}:00Z`, status: 'confirmed', order_source: 'staff', needs_pos_confirmation: false, ...over })
  const session = {
    session_id: 's1',
    orders: [
      o('duyet-som', '10:00', { confirmed_at: '2026-12-28T10:01:00Z', confirmed_by_name: 'Lan' }),
      o('goi-truoc-duyet-sau', '09:00', { confirmed_at: '2026-12-28T10:30:00.5Z', confirmed_by_name: 'Hoa' }),
      o('cho-cu', '11:00', { status: 'pending', order_source: 'customer_zalo', needs_pos_confirmation: true }),
      o('cho-moi', '11:05', { status: 'pending', needs_pos_confirmation: true }),
      o('ghi-tay', '11:10', { status: 'pending', order_source: 'pos' }),
      o('dat-truoc', '08:00', { order_source: 'reservation_preorder' }),
      o('tu-vao-bep', '10:10', { status: 'pending', needs_pos_confirmation: false }),
    ],
    rejected_orders: [o('tu-choi', '10:15', { status: 'cancelled', rejected_at: '2026-12-28T10:20:00Z', rejected_by_name: 'Lan' })],
  }
  it('lượt chờ duyệt tách riêng, mới gọi đứng đầu', () => {
    expect(tableCalls([session]).pending.map((r) => r.o.id)).toEqual(['cho-moi', 'cho-cu'])
  })
  it('lịch sử xếp theo lúc duyệt / từ chối, không lẫn món ghi tay và món đặt trước', () => {
    expect(tableCalls([session]).decided.map((r) => [r.o.id, r.decision.kind, r.decision.by])).toEqual([
      ['goi-truoc-duyet-sau', 'approved', 'Hoa'],
      ['tu-choi', 'rejected', 'Lan'],
      ['tu-vao-bep', 'auto', null],
      ['duyet-som', 'approved', 'Lan'],
    ])
  })
  it('DB cũ chưa trả giờ duyệt: vẫn là đã duyệt, không có giờ và người', () => {
    const { decided } = tableCalls([{ session_id: 's1', orders: [o('a', '10:00')] }])
    expect(decided[0].decision).toEqual({ kind: 'approved', at: null, by: null })
  })
})
