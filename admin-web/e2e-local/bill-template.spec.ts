import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { parseBillTemplate } from '../lib/bill-template'
import { closeRenderer, openRenderer } from './render-bill'

// Quán chưa chỉnh mẫu thì hoá đơn phải in ra giống bản gốc TỪNG ĐIỂM ẢNH.
// fixtures/bill-goc/*.html vẽ bằng mã TRƯỚC khi có mẫu hoá đơn. Chỉ ghi lại khi cố ý đổi tờ hoá đơn của mọi quán:
//   GHI_BILL_GOC=1 npx playwright test -c playwright.local.config.ts
const GOC = path.join(__dirname, 'fixtures/bill-goc')
const TEN = ['thuong', 'nhieu-mam', 'giam-gia', 'da-thu', 'co-qr', 'in-thu', 'khong-dia-chi']

let r: Awaited<ReturnType<typeof openRenderer>>
test.beforeAll(async () => { r = await openRenderer() })
test.afterAll(closeRenderer)

async function shoot(page: Page, bill: string) {
  await page.emulateMedia({ media: 'print' })
  await page.setContent(r.page(bill))
  await page.evaluate(() => document.fonts.ready)
  return page.screenshot({ fullPage: true })
}

test('đủ bảy hoá đơn mẫu', () => {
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

for (const size of ['sm', 'md', 'lg', 'xl'] as const) {
  test(`cỡ ${size}: tên dài xuống dòng trong 72mm, cột tiền không bị đẩy ra ngoài`, async ({ page }, info) => {
    const { bill, qr } = r.billDai()
    for (const align of ['left', 'center', 'right', 'spread']) {
      const template = parseBillTemplate({
        blocks: ['store_name', 'address', 'phone', 'title', 'printed_at', 'core', 'qr', 'footer'].map((id) => ({
          id, size, align, bold: true, text: `${'X'.repeat(80)}\n<b>&</b> hẹn gặp lại`,
        })),
        core: { table: { size, bold: true }, itemSize: size, totalSize: size },
      })
      const anh = await shoot(page, r.renderBill({ bill, qr, template }))
      if (align === 'spread') await info.attach(size, { body: anh, contentType: 'image/png' })

      const loi = await page.evaluate(() => {
        const khung = document.querySelector('.bill')!.getBoundingClientRect()
        const ra: string[] = []
        // Đo từng dòng CHỮ thật (Range), không đo khung thẻ: chữ tràn thì khung thẻ vẫn nằm yên.
        const o = (n: Node) => { const g = document.createRange(); g.selectNodeContents(n); return [...g.getClientRects()] }
        const chu = document.createTreeWalker(document.querySelector('.bill')!, NodeFilter.SHOW_TEXT)
        while (chu.nextNode()) {
          if (o(chu.currentNode).some((b) => b.left < khung.left - 0.5 || b.right > khung.right + 0.5)) ra.push(`tràn: ${chu.currentNode.textContent}`)
        }
        for (const dong of document.querySelectorAll('.bill .row')) {
          const [ten, so] = [dong.querySelector('.name')!, dong.querySelector('.num')!]
          const trai = Math.min(...o(so).map((b) => b.left))
          if (new Set(o(so).map((b) => b.top)).size > 1) ra.push(`tiền gãy dòng: ${so.textContent}`)
          if (Math.abs(so.getBoundingClientRect().right - khung.right) > 0.5) ra.push(`tiền không sát lề phải: ${so.textContent}`)
          if (o(ten).some((b) => b.right > trai + 0.5)) ra.push(`tên đè lên tiền: ${ten.textContent}`)
        }
        return ra
      })
      expect(loi).toEqual([])
      await expect(page.locator('.bill')).toContainText('1.000.090.000đ')
      await expect(page.locator('.bill b')).toHaveCount(0) // lời cuối là chữ, không phải thẻ
    }
  })
}
