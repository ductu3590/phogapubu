import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PrintFailed } from './print-failed'

describe('PrintFailed', () => {
  it('hiện lời lỗi chữ đỏ', () => {
    const html = renderToStaticMarkup(<PrintFailed message="Đơn không còn món để in" />)
    expect(html).toContain('role="alert"')
    expect(html).toContain('text-red-600')
    expect(html).toContain('Đơn không còn món để in')
  })
})
