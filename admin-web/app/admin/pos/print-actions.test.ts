import { describe, expect, it, vi } from 'vitest'
import { confirmAndPrint, printAddedItems, reprintRequest } from './print-actions'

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

describe('printAddedItems', () => {
  it('chỉ in phiếu bếp của đúng lượt vừa thêm', async () => {
    const d = deps()
    expect(await printAddedItems('o1', d.printDocument)).toBeNull()
    expect(d.printDocument).toHaveBeenCalledTimes(1)
    expect(d.printDocument).toHaveBeenCalledWith({ kind: 'order', orderId: 'o1', slip: 'kitchen' })
  })
  it('in trả lỗi hoặc ném: trả câu lỗi, không ném', async () => {
    const d = deps({ print: { ok: false, error: 'Hàng đợi đầy' } })
    expect(await printAddedItems('o1', d.printDocument)).toBe('Hàng đợi đầy')
    d.printDocument.mockRejectedValueOnce(new Error('network'))
    expect(await printAddedItems('o1', d.printDocument)).toBe('network')
  })
})

describe('reprintRequest', () => {
  it('lượt thu ngân thêm tay: chỉ in lại phiếu bếp', () => {
    expect(reprintRequest({ id: 'o1', order_source: 'pos' })).toEqual({ kind: 'order', orderId: 'o1', slip: 'kitchen', reprint: true })
  })
  it('lượt khác: in lại như cũ', () => {
    expect(reprintRequest({ id: 'o1', order_source: 'staff' })).toEqual({ kind: 'order', orderId: 'o1', reprint: true })
  })
})
