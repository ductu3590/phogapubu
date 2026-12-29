import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { closeRenderer, openRenderer } from './render-bill'

// Quán chưa chỉnh mẫu thì hoá đơn phải in ra giống bản gốc TỪNG ĐIỂM ẢNH.
// fixtures/bill-goc/*.html vẽ bằng mã TRƯỚC khi có mẫu hoá đơn. Chỉ ghi lại khi cố ý đổi tờ hoá đơn của mọi quán:
//   GHI_BILL_GOC=1 npx playwright test -c playwright.local.config.ts
const GOC = path.join(__dirname, 'fixtures/bill-goc')
const TEN = ['thuong', 'nhieu-mam', 'giam-gia', 'da-thu', 'co-qr', 'in-thu']

let r: Awaited<ReturnType<typeof openRenderer>>
test.beforeAll(async () => { r = await openRenderer() })
test.afterAll(closeRenderer)

async function shoot(page: Page, bill: string) {
  await page.emulateMedia({ media: 'print' })
  await page.setContent(r.page(bill))
  await page.evaluate(() => document.fonts.ready)
  return page.screenshot({ fullPage: true })
}

test('đủ sáu hoá đơn mẫu', () => {
  expect(Object.keys(r.CASES)).toEqual(TEN)
})

for (const ten of TEN) {
  test(`mẫu gốc in giống hôm nay từng điểm ảnh: ${ten}`, async ({ page }, info) => {
    const file = path.join(GOC, `${ten}.html`)
    if (process.env.GHI_BILL_GOC) writeFileSync(file, r.renderCase(ten))
    const goc = await shoot(page, readFileSync(file, 'utf8'))
    const moi = await shoot(page, r.renderCase(ten))
    // Tệp PNG giống từng byte → ảnh giống từng điểm (cùng trình duyệt, cùng bộ nén).
    if (!goc.equals(moi)) {
      await info.attach('goc', { body: goc, contentType: 'image/png' })
      await info.attach('moi', { body: moi, contentType: 'image/png' })
    }
    expect(goc.equals(moi), 'ảnh hoá đơn khác bản gốc').toBe(true)
  })
}
