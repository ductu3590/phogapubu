import { describe, expect, it } from 'vitest'
import { AGENT_KINDS, browserPrintUrl } from './print-request'

describe('print-request', () => {
  it('browserPrintUrl đúng từng kind, giữ nguyên URL hiện tại', () => {
    expect(browserPrintUrl({ kind: 'order', orderId: 'o1' })).toBe('/print/order?id=o1')
    expect(browserPrintUrl({ kind: 'preorder_job', jobId: 'j1' })).toBe('/print/order?job=j1')
    expect(browserPrintUrl({ kind: 'bill', sessionIds: ['a', 'b'] })).toBe('/print/bill?ids=a,b')
    expect(browserPrintUrl({ kind: 'day_report', date: '2026-11-05' })).toBe('/print/day-report?date=2026-11-05')
    expect(browserPrintUrl({ kind: 'shift_report', shiftId: 's1' })).toBe('/print/shift-report?id=s1')
    expect(browserPrintUrl({ kind: 'debt_statement', customerId: 'c 1' })).toBe('/print/debt-statement?customer=c%201')
  })

  it('phiếu đơn: URL mang slip và reprint', () => {
    expect(browserPrintUrl({ kind: 'order', orderId: 'o1', slip: 'kitchen' })).toBe('/print/order?id=o1&slip=kitchen')
    expect(browserPrintUrl({ kind: 'order', orderId: 'o1', reprint: true })).toBe('/print/order?id=o1&reprint=1')
    expect(browserPrintUrl({ kind: 'order', orderId: 'o1', slip: 'kitchen', reprint: true })).toBe('/print/order?id=o1&slip=kitchen&reprint=1')
    expect(browserPrintUrl({ kind: 'preorder_job', jobId: 'j1', reprint: true })).toBe('/print/order?job=j1&reprint=1')
  })

  it('phiếu huỷ món: URL mang món, lần giảm số lượng và reprint', () => {
    expect(browserPrintUrl({ kind: 'void_slip', orderItemId: 'i1', changeId: null })).toBe('/print/void?item=i1')
    expect(browserPrintUrl({ kind: 'void_slip', orderItemId: 'i 1', changeId: 'c1' })).toBe('/print/void?item=i%201&change=c1')
    expect(browserPrintUrl({ kind: 'void_slip', orderItemId: 'i1', changeId: null, reprint: true })).toBe('/print/void?item=i1&reprint=1')
    expect(browserPrintUrl({ kind: 'void_slip', orderItemId: 'i1', changeId: 'c1', reprint: true })).toBe('/print/void?item=i1&change=c1&reprint=1')
  })

  it('reprint không đổi URL hoá đơn', () => {
    expect(browserPrintUrl({ kind: 'bill', sessionIds: ['a'], reprint: true })).toBe('/print/bill?ids=a')
  })

  it('AGENT_KINDS có shift_report; bảng kê công nợ chỉ in bằng trình duyệt', () => {
    for (const k of ['order', 'preorder_job', 'bill', 'day_report', 'shift_report', 'void_slip'] as const) expect(AGENT_KINDS.has(k)).toBe(true)
    expect(AGENT_KINDS.has('debt_statement')).toBe(false)
  })
})
