// Cài đặt chung kiểu danh mục (docs/testing/yg-chinh-sua/DOT-4.md, Test 5–6). Chạy trên Bảo Lương.
// Có lưu thật vào quán (phạm vi ship, địa chỉ, kiểu chuông): afterAll trả lại đúng các cột cũ kể cả khi có bài đỏ.
import { test as base, expect, type Page } from '@playwright/test'
import { readRunState, serviceClient } from './seed'

const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
      await use(errors)
      expect(errors, 'Trang có lỗi console').toEqual([])
    },
    { auto: true },
  ],
})
test.describe.configure({ timeout: 120_000 })

const COT = 'name, logo_url, zalo_oa_url, address, google_maps_url, phone, about_text, takeaway_banner_url, wifi_name, wifi_password, delivery_area_note, terms_of_use, bell_style'
type Quan = Record<string, string | null>
const docQuan = async () => {
  const { data, error } = await serviceClient().from('stores').select(COT).eq('id', readRunState().storeId).single()
  if (error) throw new Error(`Không đọc được cài đặt quán: ${error.message}`)
  return data as unknown as Quan
}
let cu: Quan
test.beforeAll(async () => { cu = await docQuan() })
test.afterAll(async () => {
  if (!cu) return
  const { error } = await serviceClient().from('stores').update(cu).eq('id', readRunState().storeId)
  if (error) throw new Error(`CHƯA trả lại được cài đặt cũ của Bảo Lương: ${error.message}`)
})

const hop = (page: Page) => page.getByRole('dialog', { name: 'Cài đặt', exact: true })
const danhMuc = (page: Page) => hop(page).getByRole('navigation', { name: 'Các mục Cài đặt chung' })
const chon = (page: Page, ten: string) => danhMuc(page).getByRole('button', { name: ten })
const muc = (page: Page, ten: string) => hop(page).getByRole('region', { name: ten, exact: true })
const hoi = (page: Page) => page.locator('dialog[open]').filter({ hasText: 'Thoát khi chưa lưu?' })
const mo = async (page: Page) => {
  await page.goto('/admin/pos')
  await page.getByRole('link', { name: 'Cài đặt', exact: true }).first().click()
  await expect(danhMuc(page)).toBeVisible({ timeout: 30_000 })
}
const MUC = ['Nhận đơn và giờ phục vụ', 'Thông tin quán', 'Hiển thị trên Mini App', 'In ấn và mẫu hoá đơn', 'Tài khoản nhận tiền', 'Ca và ngày kinh doanh', 'Âm thanh thông báo', 'Quy trình vận hành']

test('danh mục: thấy đủ 8 mục không phải cuộn, bấm mục nào chỉ hiện mục đó', async ({ page }) => {
  await mo(page)
  for (const ten of MUC) await expect(chon(page, ten)).toBeInViewport({ ratio: 1 })
  await expect(muc(page, MUC[0])).toBeVisible()
  for (const ten of MUC) {
    await chon(page, ten).click()
    await expect(muc(page, ten)).toBeVisible()
    for (const khac of MUC.filter((m) => m !== ten)) await expect(muc(page, khac)).toBeHidden()
  }
})

test('sửa dở rồi sang mục khác không mất chữ; tắt hộp khi chưa lưu thì hỏi và nêu đúng mục', async ({ page }) => {
  await mo(page)
  await chon(page, 'Thông tin quán').click()
  const diaChi = muc(page, 'Thông tin quán').getByLabel('Địa chỉ quán')
  await diaChi.fill('Địa chỉ đang gõ dở')
  await chon(page, 'Âm thanh thông báo').click()
  await expect(chon(page, 'Thông tin quán')).toContainText('Chưa lưu')
  await expect(chon(page, 'Âm thanh thông báo')).not.toContainText('Chưa lưu')
  await chon(page, 'Thông tin quán').click()
  await expect(diaChi).toHaveValue('Địa chỉ đang gõ dở')

  for (const thoat of [() => hop(page).getByRole('button', { name: 'Đóng (Esc)' }).click(), () => page.keyboard.press('Escape'), () => hop(page).getByRole('link', { name: 'Nhân viên' }).click()]) {
    await thoat()
    await expect(hoi(page)).toContainText('mục Thông tin quán sẽ mất')
    await hoi(page).getByRole('button', { name: 'Huỷ', exact: true }).click()
    await expect(hoi(page)).toBeHidden()
    await expect(diaChi).toHaveValue('Địa chỉ đang gõ dở')
  }
  // Gõ lại đúng chữ cũ thì không còn gì để hỏi.
  await diaChi.fill(cu.address ?? '')
  await expect(chon(page, 'Thông tin quán')).not.toContainText('Chưa lưu')
  await hop(page).getByRole('button', { name: 'Đóng (Esc)' }).click()
  await expect(hop(page)).toBeHidden()
  await expect(page).toHaveURL(/\/admin\/pos/)
  expect(await docQuan()).toEqual(cu)
})

test('hai mục thông tin quán lưu riêng: lưu mục này không xoá ô của mục kia', async ({ page }) => {
  await mo(page)
  await chon(page, 'Hiển thị trên Mini App').click()
  const app = muc(page, 'Hiển thị trên Mini App')
  await app.getByLabel('Phạm vi ship').fill('E2E ship 3km')
  await app.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(app.getByRole('status')).toHaveText('Đã lưu', { timeout: 20_000 })
  expect(await docQuan()).toEqual({ ...cu, delivery_area_note: 'E2E ship 3km' })

  await chon(page, 'Thông tin quán').click()
  const tt = muc(page, 'Thông tin quán')
  await tt.getByLabel('Địa chỉ quán').fill('E2E địa chỉ mới')
  await tt.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(tt.getByRole('status')).toHaveText('Đã lưu', { timeout: 20_000 })
  expect(await docQuan()).toEqual({ ...cu, delivery_area_note: 'E2E ship 3km', address: 'E2E địa chỉ mới' })

  // Link sai: báo lỗi, chữ vừa gõ còn nguyên, không ghi gì.
  await tt.getByLabel('Link Google Maps').fill('http://sai')
  await tt.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(tt.getByRole('alert')).toContainText('https://')
  await expect(tt.getByLabel('Link Google Maps')).toHaveValue('http://sai')
  expect((await docQuan()).google_maps_url).toBe(cu.google_maps_url)

  // Lưu xong tắt hộp là về POS, không hỏi.
  await tt.getByLabel('Link Google Maps').fill(cu.google_maps_url ?? '')
  await hop(page).getByRole('button', { name: 'Đóng (Esc)' }).click()
  await expect(hop(page)).toBeHidden()
  await mo(page)
  await chon(page, 'Hiển thị trên Mini App').click()
  await expect(app.getByLabel('Phạm vi ship')).toHaveValue('E2E ship 3km')
})

test('đổi kiểu chuông: dòng tóm tắt ở danh mục đổi theo; từ mẫu hoá đơn quay lại đúng mục In ấn', async ({ page }) => {
  await mo(page)
  await chon(page, 'Âm thanh thông báo').click()
  const nhan = cu.bell_style === 'soft' ? 'Ding-dong kép (chuẩn)' : 'Gõ nhẹ (không gây ồn)'
  await muc(page, 'Âm thanh thông báo').getByLabel(nhan).check()
  await expect(chon(page, 'Âm thanh thông báo')).toContainText('Chưa lưu')
  await muc(page, 'Âm thanh thông báo').getByRole('button', { name: 'Lưu kiểu chuông' }).click()
  await expect(chon(page, 'Âm thanh thông báo')).toContainText(nhan, { timeout: 20_000 })
  await expect(chon(page, 'Âm thanh thông báo')).not.toContainText('Chưa lưu')
  await expect(muc(page, 'Âm thanh thông báo')).toBeVisible()

  await chon(page, 'In ấn và mẫu hoá đơn').click()
  await muc(page, 'In ấn và mẫu hoá đơn').getByRole('link', { name: 'Sửa mẫu hoá đơn' }).click()
  await expect(hop(page).getByRole('heading', { name: 'Mẫu hoá đơn', exact: true })).toBeVisible({ timeout: 30_000 })
  await hop(page).getByRole('link', { name: 'Cài đặt', exact: true }).click()
  await expect(muc(page, 'In ấn và mẫu hoá đơn')).toBeVisible({ timeout: 30_000 })
  await hop(page).getByRole('button', { name: 'Đóng (Esc)' }).click()
  await expect(page).toHaveURL(/\/admin\/pos/)
  await expect(hop(page)).toBeHidden()
})

test('điện thoại: danh mục trước, vào mục rồi quay lại; mục dài vẫn thấy nút Lưu sát đáy', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/admin/settings')
  const nav = page.getByRole('navigation', { name: 'Các mục Cài đặt chung' })
  await expect(nav).toBeVisible()
  await expect(page.getByRole('region', { name: MUC[0], exact: true })).toBeHidden()
  await nav.getByRole('button', { name: 'Hiển thị trên Mini App' }).click()
  await expect(nav).toBeHidden()
  const app = page.getByRole('region', { name: 'Hiển thị trên Mini App', exact: true })
  const thanh = await app.getByRole('button', { name: 'Lưu', exact: true }).evaluate((b) => b.parentElement!.getBoundingClientRect().bottom)
  expect(Math.abs(thanh - 844), 'Thanh Lưu sát đáy, không hở chữ bên dưới').toBeLessThanOrEqual(1)
  await page.getByRole('button', { name: 'Các mục cài đặt' }).click()
  await expect(nav).toBeVisible()
  await expect(app).toBeHidden()
})
