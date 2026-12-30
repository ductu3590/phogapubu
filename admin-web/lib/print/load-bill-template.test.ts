import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_BILL_TEMPLATE } from '@/lib/bill-template'
import { BILL_TEMPLATE_TIMEOUT_MS, loadBillTemplate } from './load-bill-template'

type Res = { data: unknown; error: { message: string } | null }
function fake(result: () => Promise<Res>) {
  const eq = vi.fn(() => ({ maybeSingle: result }))
  const select = vi.fn(() => ({ eq }))
  const from = vi.fn(() => ({ select }))
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { client: { from } as any, from, select, eq }
}
const layout = { blocks: [{ id: 'footer', text: 'Hẹn gặp lại' }] }
const footer = (t: typeof DEFAULT_BILL_TEMPLATE) => t.blocks.find((b) => b.id === 'footer')?.text

const log = vi.spyOn(console, 'error').mockImplementation(() => {})
beforeEach(() => { vi.useFakeTimers(); log.mockClear() })
afterEach(() => { vi.useRealTimers() })

describe('loadBillTemplate', () => {
  it('đọc mẫu của đúng quán và làm sạch', async () => {
    const c = fake(async () => ({ data: { layout }, error: null }))
    const mau = await loadBillTemplate(c.client, 'store-9')
    expect(footer(mau)).toBe('Hẹn gặp lại')
    expect(mau.blocks).toHaveLength(DEFAULT_BILL_TEMPLATE.blocks.length)
    expect(c.from).toHaveBeenCalledWith('store_bill_templates')
    expect(c.select).toHaveBeenCalledWith('layout')
    expect(c.eq).toHaveBeenCalledWith('store_id', 'store-9')
    expect(vi.getTimerCount()).toBe(0)
    expect(log).not.toHaveBeenCalled()
  })

  it('quán chưa chỉnh: mẫu gốc, không báo lỗi', async () => {
    expect(await loadBillTemplate(fake(async () => ({ data: null, error: null })).client, 's')).toEqual(DEFAULT_BILL_TEMPLATE)
    expect(log).not.toHaveBeenCalled()
  })

  it.each([
    ['chưa có bảng', async (): Promise<Res> => ({ data: null, error: { message: "Could not find the table 'public.store_bill_templates'" } })],
    ['mạng đứt', (): Promise<Res> => Promise.reject(new Error('fetch failed'))],
    ['client ném ngay', (): Promise<Res> => { throw new Error('x') }],
  ])('%s: mẫu gốc, ghi log, dọn timer', async (_, result) => {
    expect(await loadBillTemplate(fake(result).client, 's')).toEqual(DEFAULT_BILL_TEMPLATE)
    expect(log).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('đọc treo quá 1,5 giây: mẫu gốc; lỗi đến muộn không thành unhandled rejection', async () => {
    expect(BILL_TEMPLATE_TIMEOUT_MS).toBe(1500)
    let hong!: (e: Error) => void
    const c = fake(() => new Promise<Res>((_, reject) => { hong = reject }))
    const xong = vi.fn()
    const cho = loadBillTemplate(c.client, 's').then((m) => { xong(); return m })
    await vi.advanceTimersByTimeAsync(1499)
    expect(xong).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(await cho).toEqual(DEFAULT_BILL_TEMPLATE)
    expect(log).toHaveBeenCalledTimes(1)
    hong(new Error('muộn'))
    await vi.advanceTimersByTimeAsync(0)
  })
})
