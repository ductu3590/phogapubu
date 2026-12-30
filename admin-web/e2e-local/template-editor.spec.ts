import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import type { BillTemplate } from '../lib/bill-template'
import { closeRenderer, openRenderer } from './render-bill'

// Trang "Mẫu hoá đơn" bấm thật trong trình duyệt: không mở cổng (page.route trả nội dung), không cần Next, không DB.
const URL_TRANG = 'http://mevo.test/admin/settings/bill-template'
const GIA = '\0server-action-gia'
// next/link thật cần bộ định tuyến của Next: thay bằng thẻ <a> thường (bộ chặn rời trang bắt ở mức document).
const LINK_GIA = '\0next-link-gia'

let r: Awaited<ReturnType<typeof openRenderer>>
let js = ''
test.beforeAll(async () => {
  r = await openRenderer()
  const { build } = await import('vite')
  const root = path.join(__dirname, '..')
  const out = await build({
    root,
    configFile: false,
    logLevel: 'error',
    resolve: { alias: { '@': root } },
    plugins: [{
      name: 'server-action-gia',
      enforce: 'pre',
      // Bí danh '@' đã được Vite đổi thành đường dẫn đầy đủ trước khi tới đây.
      resolveId: (id) => (/[\\/]lib[\\/]actions[\\/]/.test(id) ? GIA : id === 'next/link' ? LINK_GIA : null),
      load: (id) => id === GIA
        ? `export const saveBillTemplate = (t) => window.goiServer('luu', t)
           export const enqueueTestPrint = (id) => window.goiServer('in-thu', id)`
        : id === LINK_GIA
          ? `import { createElement } from 'react'
             export default (props) => createElement('a', props)`
          : null,
    }],
    build: { write: false, minify: false, rollupOptions: { input: path.join(__dirname, 'template-editor-entry.tsx'), output: { format: 'iife' } } },
  })
  const chunk = (Array.isArray(out) ? out : [out]).flatMap((o) => ('output' in o ? o.output : [])).find((o) => o.type === 'chunk')
  js = chunk && 'code' in chunk ? chunk.code : ''
})
test.afterAll(closeRenderer)
test.use({ viewport: { width: 1366, height: 768 } })

type KetQua = { ok: true } | { ok: false; error: string }
async function mo(page: Page, traLoi: () => KetQua | Promise<KetQua> = () => ({ ok: true })) {
  const goi: [string, unknown][] = []
  const loi: string[] = []
  page.on('pageerror', (e) => loi.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') loi.push(m.text()) })
  await page.exposeFunction('goiServer', async (ten: string, x: unknown) => { goi.push([ten, x]); return traLoi() })
  await page.route('**/*', (route) => {
    const p = new URL(route.request().url()).pathname
    if (p === '/app.js') return route.fulfill({ contentType: 'text/javascript', body: js })
    if (p === '/favicon.ico') return route.fulfill({ status: 204 })
    return route.fulfill({ contentType: 'text/html', body: r.page('<div id="root" class="contents"></div><script src="/app.js"></script>') })
  })
  await page.goto(URL_TRANG)
  await expect(page.getByRole('heading', { name: 'Mẫu hoá đơn' }), loi.join('\n')).toBeVisible()
  return { goi, loi }
}
const nut = (page: Page, ten: string) => page.getByRole('button', { name: ten, exact: true })
const thuTu = (page: Page) => page.locator('li button[aria-label$=" lên"]').evaluateAll((ds) => ds.map((d) => d.getAttribute('aria-label')!.slice(4, -4)))

test('xem trước giống tờ in từng điểm ảnh, và kiểu của tờ in không lan ra trang', async ({ page, context }) => {
  const { loi } = await mo(page)
  const trai = page.locator('fieldset')
  const truoc = await trai.screenshot()
  // Lấy đúng HTML đang xem trước đặt lên trang in thật (chỉ có hoá đơn, không có khung quản trị).
  const html = await page.locator('.bill').evaluate((el) => {
    const ban = el.parentElement!.cloneNode(true) as HTMLElement
    // React tách "Giảm giá (" · "10%" · ")" thành ba nút chữ; chép HTML thì gộp làm một, bề rộng lệch 1/64px. Máy chủ của
    // Next chèn <!-- --> giữa chúng, ở đây làm y vậy.
    for (const e of [ban, ...ban.querySelectorAll('*')]) for (const n of [...e.childNodes]) {
      if (n.nodeType === Node.TEXT_NODE && n.nextSibling?.nodeType === Node.TEXT_NODE) n.after(document.createComment(' '))
    }
    return ban.innerHTML
  })
  const in80 = await context.newPage()
  await in80.setContent(r.page(html))
  // Đưa cả hai về cùng một chỗ trên màn (toạ độ lẻ khác nhau thì nét chữ làm tròn khác nhau) và ẩn mọi thứ phía sau: tờ
  // rộng 272,125px nên cột điểm cuối của ảnh lộ nền sau nó.
  const chup = async (p: Page) => {
    const kieu = await p.addStyleTag({ content: 'body * { visibility: hidden } .bill, .bill * { visibility: visible } .bill { position: fixed; inset: 0 auto auto 0; margin: 0 !important; background: #fff; z-index: 99 }' })
    const anh = await p.locator('.bill').screenshot()
    await kieu.evaluate((el) => (el as Element).remove())
    return anh
  }
  expect((await chup(page)).equals(await chup(in80)), 'xem trước khác tờ in').toBe(true)
  // Gỡ <style> của hoá đơn: phần chỉnh bên trái không được đổi điểm nào.
  await page.evaluate(() => document.querySelector('.bill')!.parentElement!.querySelector('style')!.remove())
  expect(truoc.equals(await trai.screenshot()), 'kiểu của tờ in lan ra trang').toBe(true)
  expect(loi).toEqual([])
})

test('đổi cỡ, đổi thứ tự thấy ngay; lưu xong mới in thử được', async ({ page }) => {
  const { goi } = await mo(page)
  const tenQuan = page.locator('.bill').getByText('Yên Garden')
  await expect(nut(page, 'Lưu')).toBeDisabled()
  await expect(nut(page, 'In thử')).toBeEnabled()

  await page.getByLabel('Cỡ chữ Tên quán').selectOption('xl')
  await expect(tenQuan).toHaveCSS('font-size', '20px')
  await expect(nut(page, 'In thử')).toBeDisabled()
  await expect(page.getByText('Có thay đổi chưa lưu. Lưu xong mới in thử được.')).toBeVisible()

  // Bấm bằng bàn phím liên tiếp: nút vẫn giữ con trỏ sau khi dòng đổi chỗ.
  await nut(page, 'Đưa Địa chỉ xuống').focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  expect((await thuTu(page)).slice(0, 4)).toEqual(['Tên quán', 'Số điện thoại', 'Chữ HOÁ ĐƠN', 'Địa chỉ'])

  await nut(page, 'Lưu').click()
  await expect(page.getByText('Đã lưu mẫu hoá đơn.')).toBeVisible()
  await expect(nut(page, 'Lưu')).toBeDisabled()
  const [ten, mau] = goi[0] as [string, BillTemplate]
  expect(ten).toBe('luu')
  expect(mau.blocks[0]).toMatchObject({ id: 'store_name', size: 'xl' })
  expect(mau.blocks[3].id).toBe('address')

  await nut(page, 'In thử').click()
  await expect(page.getByText('Đã gửi phiếu in thử tới trạm Quầy.')).toBeVisible()
  expect(goi[1]).toEqual(['in-thu', 'st-quay'])
})

test('kéo tay nắm để đổi thứ tự', async ({ page }) => {
  await mo(page)
  const dong = page.locator('fieldset li')
  await dong.nth(7).locator('[draggable=true]').dragTo(dong.nth(1))
  expect((await thuTu(page)).slice(0, 3)).toEqual(['Tên quán', 'Lời cuối', 'Địa chỉ'])
  await expect(dong.nth(1)).not.toHaveCSS('opacity', '0.6')
})

test('đang lưu thì không kéo được: thứ tự vừa đổi sẽ bị bản đã lưu đè mất', async ({ page }) => {
  let xong: (v: KetQua) => void = () => {}
  await mo(page, () => new Promise<KetQua>((r) => { xong = r }))
  await nut(page, 'Chữ đậm Tên quán').click()
  await nut(page, 'Lưu').click()
  const dong = page.locator('fieldset li')
  await dong.nth(7).locator('[draggable=true]').dragTo(dong.nth(1))
  expect((await thuTu(page))[1]).toBe('Địa chỉ')
  xong({ ok: true })
  await expect(page.getByText('Đã lưu mẫu hoá đơn.')).toBeVisible()
})

test('lưu lỗi (máy chủ từ chối hoặc đứt mạng): hiện câu lỗi, giữ nguyên thay đổi', async ({ page }) => {
  let lan = 0
  await mo(page, () => { if (lan++ === 0) return { ok: false, error: 'Chỉ chủ quán mới sửa được mẫu hoá đơn' }; throw new Error('Failed to fetch') })
  await page.getByLabel('Nội dung lời cuối').fill('Hẹn gặp lại')
  await nut(page, 'Lưu').click()
  await expect(page.getByRole('alert')).toHaveText('Chỉ chủ quán mới sửa được mẫu hoá đơn')
  await nut(page, 'Lưu').click()
  await expect(page.getByRole('alert')).toHaveText('Không gửi được. Kiểm tra mạng rồi thử lại.')
  await expect(page.getByLabel('Nội dung lời cuối')).toHaveValue('Hẹn gặp lại')
  await expect(page.locator('.bill')).toContainText('Hẹn gặp lại')
  await expect(nut(page, 'Lưu')).toBeEnabled()
})

test('lời cuối dừng ở 120 ký tự; để trống rồi lưu thì về câu gốc', async ({ page }) => {
  await mo(page)
  const o = page.getByLabel('Nội dung lời cuối')
  await o.fill('ă'.repeat(130))
  await expect(page.getByText('120/120')).toBeVisible()
  await o.fill('')
  await expect(page.getByText('Để trống thì in câu gốc.')).toBeVisible()
  await o.fill(' ')
  await nut(page, 'Lưu').click()
  await expect(o).toHaveValue('Cảm ơn quý khách — hẹn gặp lại!')
})

test('Về mẫu gốc hỏi lại rồi mới xoá', async ({ page }) => {
  const { goi } = await mo(page)
  await expect(nut(page, 'Về mẫu gốc')).toBeDisabled()
  await nut(page, 'Ẩn Địa chỉ').click()
  await expect(page.locator('.bill')).not.toContainText('Hoàng Liên')
  await nut(page, 'Lưu').click()
  await expect(page.getByText('Đã lưu mẫu hoá đơn.')).toBeVisible()
  await nut(page, 'Về mẫu gốc').click()
  const hop = page.getByRole('dialog')
  await hop.getByRole('button', { name: 'Huỷ' }).click()
  expect(goi).toHaveLength(1)
  await expect(hop).toBeHidden()
  await nut(page, 'Về mẫu gốc').click()
  await hop.getByRole('button', { name: 'Về mẫu gốc' }).click()
  await expect(page.getByText('Đã về mẫu gốc.')).toBeVisible()
  expect(goi[1]).toEqual(['luu', null])
  await expect(page.locator('.bill')).toContainText('Hoàng Liên')
  await expect(hop).toBeHidden()
  await expect(nut(page, 'Về mẫu gốc')).toBeDisabled()
})

test('rời trang khi chưa lưu thì hỏi: bấm liên kết và tải lại trang', async ({ page }) => {
  await mo(page)
  const pos = page.getByRole('link', { name: 'POS' })
  const daBam = () => page.evaluate(() => (window as unknown as { daBam: number }).daBam)
  await pos.click()
  expect(await daBam()).toBe(1) // chưa sửa gì thì không hỏi

  await nut(page, 'Chữ đậm Tên quán').click()
  await pos.click()
  const hop = page.getByRole('dialog').filter({ hasText: 'Thoát khi chưa lưu?' })
  await expect(hop).toBeVisible()
  await hop.getByRole('button', { name: 'Huỷ' }).click()
  expect(await daBam()).toBe(1)
  await expect(nut(page, 'Lưu')).toBeEnabled()

  const hoi: string[] = []
  page.once('dialog', (d) => { hoi.push(d.type()); void d.dismiss() })
  await page.evaluate(() => { location.reload() }).catch(() => {})
  await expect.poll(() => hoi).toEqual(['beforeunload'])

  await pos.click()
  await hop.getByRole('button', { name: 'Thoát, không lưu' }).click()
  await expect.poll(daBam).toBe(2) // chạy đúng việc của liên kết, đúng một lần
  await expect(nut(page, 'Lưu')).toBeDisabled()
  await expect(hop).toBeHidden()
})

test('liên kết về Cài đặt: chưa sửa thì đi luôn, chưa lưu thì hỏi trước', async ({ page }) => {
  await mo(page)
  const ve = page.getByRole('link', { name: 'Cài đặt', exact: true })
  await expect(ve).toHaveAttribute('href', '/admin/settings?muc=in-an')
  await ve.click()
  await expect(page).toHaveURL('http://mevo.test/admin/settings?muc=in-an')

  await page.goto(URL_TRANG)
  await nut(page, 'Chữ đậm Tên quán').click()
  await ve.click()
  const hop = page.getByRole('dialog').filter({ hasText: 'Thoát khi chưa lưu?' })
  await hop.getByRole('button', { name: 'Huỷ' }).click()
  await expect(page).toHaveURL(URL_TRANG)
  await expect(nut(page, 'Lưu')).toBeEnabled()

  await ve.click()
  await hop.getByRole('button', { name: 'Thoát, không lưu' }).click()
  await expect(page).toHaveURL('http://mevo.test/admin/settings?muc=in-an')
})

for (const [ten, width, height] of [['may-tinh', 1366, 768], ['dien-thoai', 375, 812], ['may-tinh-bang', 820, 1180]] as const) {
  test(`bố cục ${ten}: nút đủ 44px, không tràn ngang, xem trước đúng chỗ`, async ({ page }, info) => {
    await page.setViewportSize({ width, height })
    await mo(page)
    const nho = await page.locator('main').evaluate((m) =>
      [...m.querySelectorAll('button, select, a, label:has(input)')].filter((e) => !e.closest('dialog') && e.getClientRects().length)
        .map((e) => ({ ten: e.getAttribute('aria-label') ?? e.textContent, b: e.getBoundingClientRect() }))
        .filter(({ b }) => b.height < 44 || b.width < 44).map(({ ten }) => ten))
    expect(nho).toEqual([])
    expect(await page.evaluate(() => [...document.querySelectorAll('main, main *')].filter((e) => !e.closest('.sr-only, dialog') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible' && !e.matches('.sr-only')).map((e) => e.className))).toEqual([])
    const [chinh, xem] = [await page.locator('fieldset').boundingBox(), await page.locator('section[aria-label="Xem trước hoá đơn"]').boundingBox()]
    if (width >= 1024) expect(xem!.x).toBeGreaterThanOrEqual(chinh!.x + chinh!.width - 1)
    else expect(xem!.y).toBeGreaterThanOrEqual(chinh!.y + chinh!.height - 1)
    await info.attach(ten, { body: await page.screenshot(), contentType: 'image/png' })
  })
}
