import { describe, expect, it, vi } from 'vitest'
import { BILL_EDIT_CONNECTION_ERROR } from '@/lib/pos-bill-history'
import { confirmAndPrint, decideAndPrint, paidBillFailure, printAddedItems, printPaidBill, printQuantityCut, quantitySlipFailure, reprintRequest, voidSlipFailure } from './print-actions'

const deps = (over: { confirm?: unknown; print?: unknown } = {}) => ({
  confirmOrder: vi.fn(async () => (over.confirm ?? { ok: true, already: false }) as never),
  printDocument: vi.fn(async () => (over.print ?? { ok: true }) as never),
})

describe('confirmAndPrint', () => {
  it('confirm lỗi: không gọi printDocument', async () => {
    const d = deps({ confirm: { ok: false, error: 'Đơn đã huỷ' } })
    expect(await confirmAndPrint('o1', d)).toEqual({ ok: false, error: 'Đơn đã huỷ' })
    expect(d.printDocument).not.toHaveBeenCalled()
  })
  it('confirm được, in lỗi: ok kèm printError, đơn không bị coi là thất bại', async () => {
    const d = deps({ print: { ok: false, error: 'Hàng đợi đầy' } })
    expect(await confirmAndPrint('o1', d)).toEqual({ ok: true, already: false, printError: 'Hàng đợi đầy' })
  })
  it('confirm already: vẫn gọi printDocument, không có reprint', async () => {
    const d = deps({ confirm: { ok: true, already: true } })
    const r = await confirmAndPrint('o1', d)
    expect(r).toEqual({ ok: true, already: true, printError: null })
    expect(d.printDocument).toHaveBeenCalledWith({ kind: 'order', orderId: 'o1' })
  })
  it('printDocument ném lỗi mạng: ok kèm printError', async () => {
    const d = deps()
    d.printDocument.mockRejectedValueOnce(new Error('network'))
    expect(await confirmAndPrint('o1', d)).toEqual({ ok: true, already: false, printError: 'network' })
  })
})

describe('printPaidBill', () => {
  it('in đúng các phiên vừa thu; lỗi thì trả câu lỗi, không ném', async () => {
    const d = deps()
    expect(await printPaidBill(['s1', 's2'], d.printDocument)).toBeNull()
    expect(d.printDocument).toHaveBeenCalledWith({ kind: 'bill', sessionIds: ['s1', 's2'], paid: true })
    d.printDocument.mockRejectedValueOnce(new Error('Failed to fetch'))
    expect(paidBillFailure((await printPaidBill(['s1'], d.printDocument))!)).toBe(
      'Đã thu tiền nhưng chưa in được hoá đơn: mất kết nối. In lại ở Hoá đơn, mục Đã thanh toán, bấm hình máy in.')
  })
})

describe('printAddedItems', () => {
  it('in đủ 2 liên của đúng lượt vừa thêm', async () => {
    const d = deps()
    expect(await printAddedItems('o1', d.printDocument)).toBeNull()
    expect(d.printDocument).toHaveBeenCalledTimes(1)
    expect(d.printDocument).toHaveBeenCalledWith({ kind: 'order', orderId: 'o1' })
  })
  it('in trả lỗi hoặc ném: trả câu lỗi, không ném', async () => {
    const d = deps({ print: { ok: false, error: 'Hàng đợi đầy' } })
    expect(await printAddedItems('o1', d.printDocument)).toBe('Hàng đợi đầy')
    d.printDocument.mockRejectedValueOnce(new Error('network'))
    expect(await printAddedItems('o1', d.printDocument)).toBe('network')
  })
})

describe('mất mạng lúc xếp phiếu', () => {
  it.each(['Failed to fetch', 'TypeError: fetch failed', 'NetworkError when attempting to fetch resource.', 'Load failed'])(
    '%s: báo mất kết nối, dù in ném hay trả lỗi', async (message) => {
      const d = deps({ print: { ok: false, error: message } })
      expect(await printAddedItems('o1', d.printDocument)).toBe('mất kết nối')
      d.printDocument.mockRejectedValueOnce(new TypeError(message))
      expect(await printAddedItems('o1', d.printDocument)).toBe('mất kết nối')
    })
})

describe('reprintRequest', () => {
  it('mọi lượt in lại đủ 2 liên, kể cả lượt thu ngân thêm tay', () => {
    expect(reprintRequest('o1')).toEqual({ kind: 'order', orderId: 'o1', reprint: true })
  })
})

describe('decideAndPrint', () => {
  const voidDeps = (over: { decide?: unknown; print?: unknown } = {}) => ({
    decideItemVoid: vi.fn(async () => (over.decide ?? { ok: true, orderItemId: 'i1', changeId: 'c1' }) as never),
    printDocument: vi.fn(async () => (over.print ?? { ok: true }) as never),
  })

  it('duyệt lỗi: không in', async () => {
    const d = voidDeps({ decide: { ok: false, error: 'Món đã thay đổi, xem lại bill' } })
    expect(await decideAndPrint('v1', true, d)).toEqual({ ok: false, error: 'Món đã thay đổi, xem lại bill' })
    expect(d.printDocument).not.toHaveBeenCalled()
  })
  it('mất mạng lúc duyệt: trả lỗi kết nối, không in', async () => {
    const d = voidDeps()
    d.decideItemVoid.mockRejectedValueOnce(new Error('fetch failed'))
    expect(await decideAndPrint('v1', true, d)).toEqual({ ok: false, error: BILL_EDIT_CONNECTION_ERROR })
    expect(d.printDocument).not.toHaveBeenCalled()
  })
  it('duyệt rồi in đúng lần giảm số lượng', async () => {
    const d = voidDeps()
    expect(await decideAndPrint('v1', true, d)).toEqual({ ok: true, printError: null })
    expect(d.decideItemVoid).toHaveBeenCalledWith('v1', true)
    expect(d.printDocument).toHaveBeenCalledWith({ kind: 'void_slip', orderItemId: 'i1', changeId: 'c1' })
  })
  it('huỷ cả dòng: changeId null', async () => {
    const d = voidDeps({ decide: { ok: true, orderItemId: 'i1', changeId: null } })
    await decideAndPrint('v1', true, d)
    expect(d.printDocument).toHaveBeenCalledWith({ kind: 'void_slip', orderItemId: 'i1', changeId: null })
  })
  it('không chọn in: không gọi in', async () => {
    const d = voidDeps()
    expect(await decideAndPrint('v1', false, d)).toEqual({ ok: true, printError: null })
    expect(d.printDocument).not.toHaveBeenCalled()
  })
  it('in trả lỗi hoặc ném: vẫn ok kèm printError', async () => {
    const d = voidDeps({ print: { ok: false, error: 'Hàng đợi đầy' } })
    expect(await decideAndPrint('v1', true, d)).toEqual({ ok: true, printError: 'Hàng đợi đầy' })
    d.printDocument.mockRejectedValueOnce(new Error('network'))
    expect(await decideAndPrint('v1', true, d)).toEqual({ ok: true, printError: 'network' })
  })
})

describe('printQuantityCut', () => {
  it('in đúng lần giảm vừa lưu', async () => {
    const d = deps()
    expect(await printQuantityCut('i1', 'c1', d.printDocument)).toBeNull()
    expect(d.printDocument).toHaveBeenCalledWith({ kind: 'void_slip', orderItemId: 'i1', changeId: 'c1' })
  })
  it('không biết lần giảm nào: báo lỗi, KHÔNG in phiếu huỷ cả dòng', async () => {
    const d = deps()
    expect(await printQuantityCut('i1', null, d.printDocument)).toBe('không tìm thấy lần giảm số lượng vừa lưu')
    expect(d.printDocument).not.toHaveBeenCalled()
  })
})

describe('voidSlipFailure', () => {
  it('nói rõ món đã huỷ, chỉ thiếu phiếu; không ra hai dấu chấm', () => {
    expect(voidSlipFailure('Hàng đợi đầy')).toBe('Đã huỷ món nhưng chưa in được phiếu huỷ: Hàng đợi đầy. Nhớ báo bếp.')
    expect(voidSlipFailure('Không tìm thấy phiếu.')).toBe('Đã huỷ món nhưng chưa in được phiếu huỷ: Không tìm thấy phiếu. Nhớ báo bếp.')
  })
  it('sửa số lượng: chỉ nói đã lưu số lượng — hộp cũ có thể đã lưu một lần TĂNG', () => {
    expect(quantitySlipFailure('mất kết nối')).toBe('Đã lưu số lượng nhưng chưa in được phiếu huỷ: mất kết nối. Nhớ báo bếp.')
    expect(quantitySlipFailure('Không tìm thấy phiếu.')).toBe('Đã lưu số lượng nhưng chưa in được phiếu huỷ: Không tìm thấy phiếu. Nhớ báo bếp.')
  })
})
