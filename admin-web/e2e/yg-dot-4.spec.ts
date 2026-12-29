// Yên Garden Đợt 4 (docs/testing/yg-chinh-sua/DOT-4.md): tab "Bàn đã bỏ" (mig 168) và trang "Mẫu hoá đơn" (mig 169).
// Chạy trên Bảo Lương. Bài mẫu hoá đơn sửa mẫu THẬT của quán: afterAll trả lại đúng dòng cũ kể cả khi có bài đỏ.
import { test as base, expect, type Page } from '@playwright/test'
import { businessToday } from '../lib/daily-report'
import {
  busyTableIds, openWalkInSession, ownerSession, readRunState, recordTouchedTable, serviceClient, userClient,
} from './seed'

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
test.describe.configure({ timeout: 150_000 })

test.beforeEach(async ({ context }) => {
  // POS ở chế độ trình duyệt và lệnh in bị thay bằng dấu trên trang: không phiếu thử nào ra máy in của quán.
  await context.route('**/rest/v1/rpc/get_print_mode*', (route) => route.fulfill({ json: 'browser' }))
  await context.addInitScript(() => { window.print = () => { document.documentElement.dataset.printed = '1' } })
})

type Row = { store_id: string; layout: unknown; updated_by: string | null; updated_at: string }
let mauCu: Row | null = null
test.beforeAll(async () => {
  const { data, error } = await serviceClient().from('store_bill_templates').select('*').eq('store_id', readRunState().storeId).maybeSingle()
  if (error) throw new Error(`Không đọc được mẫu hoá đơn cũ của quán: ${error.message}`)
  mauCu = data as Row | null
})
test.afterAll(async () => {
  const bang = serviceClient().from('store_bill_templates')
  const { error } = mauCu ? await bang.upsert(mauCu) : await bang.delete().eq('store_id', readRunState().storeId)
  if (error) throw new Error(`CHƯA trả lại được mẫu hoá đơn cũ của Bảo Lương: ${error.message}`)
})

const dong = (n: number) => n.toLocaleString('vi-VN')

/** Mở phiên với một món ở bàn thật đang trống, đọc lại món và tiền. */
async function openTable(quantity: number) {
  const { storeId, tableIds } = readRunState()
  const admin = serviceClient()
  const busy = await busyTableIds()
  const { data: tables, error } = await admin.from('tables').select('id, table_number').eq('store_id', storeId).eq('is_active', true).order('table_number', { ascending: false })
  expect(error).toBeNull()
  const table = (tables ?? []).find((t) => !tableIds.includes(t.id) && !busy.has(t.id))
  expect(table, 'Cần một bàn thật đang trống ở Bảo Lương').toBeTruthy()
  recordTouchedTable(table!.id)
  const sessionId = await openWalkInSession(table!.id, quantity)
  const { data: order, error: orderError } = await admin.from('orders').select('total_amount, order_items(item_name, item_price)').eq('store_id', storeId).eq('session_id', sessionId).single()
  expect(orderError).toBeNull()
  const o = order as unknown as { total_amount: number; order_items: { item_name: string; item_price: number }[] }
  return { sessionId, table: table!.table_number as string, total: o.total_amount, item: o.order_items[0].item_name }
}

/** Doanh thu và số bill của ngày kinh doanh hôm nay, đúng hàm trang Hoá đơn & Báo cáo đọc. */
async function doanhThu() {
  const { storeId } = readRunState()
  const { data: gio } = await serviceClient().from('store_workflow_settings').select('business_day_start').eq('store_id', storeId).maybeSingle()
  const ngay = businessToday(String(gio?.business_day_start ?? '00:00').slice(0, 5))
  const { data, error } = await userClient(await ownerSession()).rpc('get_bills_report', { p_store_id: storeId, p_date: ngay })
  expect(error).toBeNull()
  const { totals } = data as { totals: Record<string, number> }
  expect(totals.revenue).toBeGreaterThanOrEqual(0)
  return totals
}

const khoi = (page: Page, ten: string) => page.getByRole('listitem').filter({ has: page.getByRole('button', { name: `Đưa ${ten} lên`, exact: true }) })
const luu = async (page: Page) => {
  await page.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Đã lưu mẫu hoá đơn.')
}

test('bỏ bàn có món: tab "Bàn đã bỏ" hiện đúng bàn, món, tiền, và không vào doanh thu', async ({ page }) => {
  const truoc = await doanhThu()
  const b = await openTable(2)
  const { error } = await userClient(await ownerSession()).rpc('close_table_session', { p_session_id: b.sessionId, p_reason: 'staff_reset', p_instrument: null })
  expect(error).toBeNull()
  expect(await doanhThu(), 'Bỏ bàn không được làm đổi doanh thu').toEqual(truoc)

  await page.goto('/admin/reports')
  await page.getByRole('link', { name: 'Bàn đã bỏ' }).or(page.getByRole('tab', { name: 'Bàn đã bỏ' })).or(page.getByRole('button', { name: 'Bàn đã bỏ' })).first().click()
  const row = page.locator('details').filter({ hasText: b.table }).first()
  await expect(row).toBeVisible({ timeout: 30_000 })
  await expect(row.locator('summary')).toContainText('2 món')
  await expect(row.locator('summary')).toContainText(dong(b.total))
  await row.locator('summary').click()
  await expect(row.getByRole('list').first()).toContainText('Ghi tay')
  await expect(row.getByRole('list').first()).toContainText(b.item)
  await expect(page.getByText('Không tính vào doanh thu', { exact: true })).toBeVisible()
  await page.screenshot({ path: 'test-results/dot4-ban-da-bo.png' })
})

test('mẫu hoá đơn: mở từ hộp Cài đặt trên POS, hộp không che trang; rời trang khi chưa lưu thì hỏi', async ({ page }) => {
  await page.goto('/admin/pos')
  await page.getByRole('link', { name: 'Cài đặt', exact: true }).click()
  const link = page.getByRole('link', { name: 'Sửa mẫu hoá đơn' })
  await expect(link).toBeVisible({ timeout: 30_000 })
  await link.click()
  await expect(page).toHaveURL(/\/admin\/settings\/bill-template$/)
  await expect(page.getByRole('heading', { name: 'Mẫu hoá đơn' })).toBeVisible()

  await khoi(page, 'Địa chỉ').getByRole('button', { name: 'Đưa Địa chỉ lên', exact: true }).click()
  const hoi = page.getByText('Rời trang khi chưa lưu?')
  // Liên kết "Cài đặt" ở đầu trang (không phải nút ở rail): cũng hỏi; ở lại thì thay đổi còn nguyên.
  await page.locator('header').getByRole('link', { name: 'Cài đặt', exact: true }).click()
  await expect(hoi).toBeVisible()
  await page.locator('dialog[open]').getByRole('button', { name: 'Huỷ', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Lưu', exact: true })).toBeEnabled()

  await page.getByRole('link', { name: 'POS', exact: true }).click()
  await expect(hoi).toBeVisible()
  await page.getByRole('button', { name: 'Rời trang', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/pos/)

  // Không sửa gì thì "Cài đặt" mở thẳng hộp Cài đặt; đóng hộp là về lại trang mẫu, không kẹt.
  await page.goto('/admin/settings/bill-template')
  await page.locator('header').getByRole('link', { name: 'Cài đặt', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Sửa mẫu hoá đơn' })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('link', { name: 'Sửa mẫu hoá đơn' }).click()
  await expect(page.getByRole('heading', { name: 'Mẫu hoá đơn' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Sửa mẫu hoá đơn' })).toBeHidden()
})

test('mẫu hoá đơn: sửa, lưu, in ra đúng mẫu trên giấy 80mm, rồi về mẫu gốc', async ({ page, context }) => {
  const b = await openTable(1)
  const loiCuoi = 'Yên Garden <cảm ơn> & hẹn gặp lại'
  await page.goto('/admin/settings/bill-template')
  const xemTruoc = page.getByRole('region', { name: 'Xem trước hoá đơn' })
  await expect(xemTruoc).toContainText('HOÁ ĐƠN')

  // Đang ở mẫu nào cũng về một mốc chung: mẫu gốc.
  const veGoc = page.getByRole('button', { name: 'Về mẫu gốc', exact: true }).first()
  if (await veGoc.isEnabled()) {
    await veGoc.click()
    await page.locator('dialog[open]').getByRole('button', { name: 'Về mẫu gốc', exact: true }).click()
    await expect(page.getByRole('status')).toContainText('Đã về mẫu gốc.')
  }
  const goc = await context.newPage()
  await goc.goto(`/print/bill?ids=${b.sessionId}`)
  await expect(goc.locator('.bill')).toContainText('Cảm ơn quý khách — hẹn gặp lại!')
  await goc.close()

  await page.getByLabel('Cỡ chữ Tên quán', { exact: true }).selectOption('xl')
  await page.getByRole('button', { name: 'Ẩn Giờ in', exact: true }).click()
  await page.getByLabel('Nội dung lời cuối').fill(loiCuoi)
  await expect(xemTruoc).toContainText(loiCuoi)
  await expect(xemTruoc).not.toContainText('In lúc')
  await expect(page.getByRole('button', { name: 'In thử', exact: true })).toBeDisabled()
  await luu(page)
  await page.screenshot({ path: 'test-results/dot4-mau-hoa-don.png' })

  // Tải lại vẫn còn mẫu đã lưu.
  await page.reload()
  await expect(page.getByLabel('Nội dung lời cuối')).toHaveValue(loiCuoi)

  const phieu = await context.newPage()
  await phieu.setViewportSize({ width: 302, height: 900 }) // 80mm
  await phieu.goto(`/print/bill?ids=${b.sessionId}`)
  const giay = phieu.locator('.bill')
  for (const chu of [loiCuoi, b.table, b.item, 'Tổng số món', `${dong(b.total)}đ`, 'mevo.vn']) await expect(giay).toContainText(chu)
  await expect(giay).not.toContainText('In lúc')
  expect(await giay.locator('> div').first().evaluate((e) => getComputedStyle(e).fontSize)).toBe('20px')
  expect(await giay.evaluate((e) => e.scrollWidth - e.clientWidth), 'Bill không tràn ngang').toBeLessThanOrEqual(0)
  await expect(phieu.locator('html')).toHaveAttribute('data-printed', '1')
  await giay.screenshot({ path: 'test-results/dot4-bill-mau-rieng.png' })
  await phieu.close()

  await veGoc.click()
  await page.locator('dialog[open]').getByRole('button', { name: 'Về mẫu gốc', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Đã về mẫu gốc.')
  const { data } = await serviceClient().from('store_bill_templates').select('store_id').eq('store_id', readRunState().storeId)
  expect(data).toEqual([])
})
