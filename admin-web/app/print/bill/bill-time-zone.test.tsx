import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildTestBill } from '@/lib/print/test-bill'
import PrintBill from './print-bill'

// Máy chủ (Vercel) chạy giờ UTC: giờ trên hoá đơn vẫn phải là giờ Việt Nam, không thì lệch 7 tiếng và React báo lỗi
// #418 (chữ máy chủ vẽ khác chữ trình duyệt vẽ).
const cu = process.env.TZ
beforeAll(() => { process.env.TZ = 'UTC' })
afterAll(() => { if (cu === undefined) delete process.env.TZ; else process.env.TZ = cu })

describe('giờ trên hoá đơn', () => {
  it('theo giờ Việt Nam dù tiến trình chạy múi giờ khác', () => {
    const iso = '2026-12-20T18:30:00.000Z' // 01:30 ngày 21/12 giờ VN
    expect(new Date(iso).getHours()).toBe(18) // chắc chắn đã đổi được múi giờ tiến trình
    const html = renderToStaticMarkup(<PrintBill bill={buildTestBill({ name: 'Q', address: null, phone: null }, new Date(iso))} />)
    expect(html).toContain('01:30 21-12')
    expect(html).not.toContain('18:30')
  })
})
