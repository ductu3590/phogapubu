// Yên Garden Đợt 1 (docs/testing/yg-chinh-sua/DOT-1.md): hai nút thêm món, mạng yếu không ghi trùng, hộp lý do,
// bill không in lý do, gộp món + ô tìm. Chạy trên Bảo Lương; bàn thử do global-teardown đóng.
// Phiếu in: Bảo Lương in qua MEVO In (chế độ agent) nên phải ép POS sang chế độ trình duyệt, không thì phiếu thử ra máy in
// thật. Chế độ trình duyệt nạp trang in vào khung ẩn; Chromium chạy ngầm không in, test chỉ bắt địa chỉ trang.
import { test, expect, type Locator, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { anonClient, e2eCustomerName, openWalkInSession, readRunState, recordOpenSessionOnTable, recordReservationByName, serviceClient, simpleMenuItemId, userClient } from './seed'

test.beforeEach(async ({ page }) => {
  await page.route('**/rest/v1/rpc/get_print_mode*', (route) => route.fulfill({ json: 'browser' }))
})

const dialog = (page: Page, text: string | RegExp) => page.locator('dialog[open]').filter({ hasText: text })
const bill = (page: Page) => page.locator('aside[aria-label="Bill"]')
const num = (s: string) => Number(s.replace(/\D/g, ''))

/** Mở phiên ở bàn thật đang trống rồi mở bill của nó. */
async function openBill(page: Page) {
  const e2e = new Set(readRunState().tableIds)
  const floor = async () => {
    await page.goto('/admin/pos')
    await page.getByRole('tab', { name: 'Sơ đồ', exact: true }).click()
    await expect(page.locator('button[data-table-id]').first()).toBeVisible({ timeout: 60_000 })
  }
  await floor()
  const free = await page.locator('button[data-table-id][data-visual-state="free"]').evaluateAll((els) =>
    els.map((e) => ({ id: e.getAttribute('data-table-id')!, label: e.getAttribute('aria-label') ?? '' })))
  const table = free.find((t) => !e2e.has(t.id) && t.label.endsWith(': Trống'))
  expect(table, 'Cần một bàn thật đang trống ở Bảo Lương').toBeTruthy()
  await openWalkInSession(table!.id)
  await floor()
  await page.locator(`button[data-table-id="${table!.id}"]`).click()
  await expect(bill(page)).toBeVisible()
}

/** Ghi lại các trang in mà POS nạp. */
function watchPrints(page: Page) {
  const urls: string[] = []
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/print/') && r.isNavigationRequest()) urls.push(u.pathname + u.search) })
  return urls
}

async function openAdd(page: Page) {
  await bill(page).getByRole('button', { name: 'Gọi thêm món' }).click()
  const sheet = dialog(page, 'Thêm món tay')
  await expect(sheet).toBeVisible()
  return sheet
}

/** Bấm một món thường (không mở hộp lựa chọn) `times` lần; trả tên món. `skip` = bỏ qua các tên này. */
async function pick(page: Page, sheet: Locator, times: number, skip: string[] = []) {
  const items = sheet.locator('div.grid button:not([disabled])')
  for (let i = 0; i < await items.count(); i++) {
    const name = (await items.nth(i).locator('span').first().innerText()).trim()
    if (skip.includes(name)) continue
    await items.nth(i).click()
    const option = page.getByRole('button', { name: /^Thêm · / })
    if (await option.isVisible()) { await page.keyboard.press('Escape'); await expect(option).toHaveCount(0); continue }
    for (let k = 1; k < times; k++) await items.nth(i).click()
    return name
  }
  throw new Error('Không có món thường nào để thử')
}

test('hai nút: không in / in đúng một phiếu bếp; bấm trùng cộng số lượng; in lại có IN LẠI', async ({ page }, info) => {
  const prints = watchPrints(page)
  await openBill(page)
  let sheet = await openAdd(page)
  await expect(sheet.getByRole('button', { name: 'Thêm, không in' })).toBeDisabled()
  await expect(sheet.getByRole('button', { name: 'Thêm & in phiếu bếp' })).toBeDisabled()
  const first = await pick(page, sheet, 3)
  await expect(sheet.locator('li').filter({ hasText: first })).toHaveCount(1)
  await expect(sheet.locator('li').filter({ hasText: first })).toContainText('3')
  await page.screenshot({ path: info.outputPath('hop-them-mon.png') })
  await sheet.getByRole('button', { name: 'Thêm, không in' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(page.getByText('Đã thêm món', { exact: true })).toBeVisible()
  expect(prints).toEqual([])

  sheet = await openAdd(page)
  await pick(page, sheet, 1)
  await sheet.getByRole('button', { name: 'Thêm & in phiếu bếp' }).click()
  await expect(sheet).toHaveCount(0)
  await expect.poll(() => prints.length).toBe(1)
  expect(prints[0]).toMatch(/^\/print\/order\?id=[0-9a-f-]+&slip=kitchen$/)

  await bill(page).getByRole('tab', { name: 'Lịch sử' }).click()
  await page.screenshot({ path: info.outputPath('lich-su.png') })
  const url = prints[0]
  await page.goto(url)
  await expect(page.locator('.lien')).toHaveCount(1)
  await expect(page.locator('.lien')).toContainText('PHIẾU BẾP')
  await page.screenshot({ path: info.outputPath('phieu-bep.png') })
  await page.goto(`${url}&reprint=1`)
  await expect(page.locator('.lien')).toContainText('PHIẾU BẾP · IN LẠI')
  await page.screenshot({ path: info.outputPath('phieu-bep-in-lai.png') })
})

test('mất phản hồi sau khi máy chủ đã lưu → khoá giỏ → bấm nút kia: món chỉ có một lần', async ({ page }, info) => {
  await openBill(page)
  const sheet = await openAdd(page)
  const seeded = await bill(page).locator('li').first().innerText()
  const name = await pick(page, sheet, 2, [seeded.split('\n')[0].trim()])
  // Cho yêu cầu tới máy chủ (đã ghi món) rồi vứt phản hồi: đúng tình huống mạng quán rớt giữa chừng.
  let dropped = 0
  await page.route('**/admin/pos**', async (route) => {
    if (route.request().method() === 'POST' && dropped === 0) { dropped++; await route.fetch(); await route.abort('connectionreset') }
    else await route.continue()
  })
  await sheet.getByRole('button', { name: 'Thêm & in phiếu bếp' }).click()
  await expect(sheet.getByRole('alert')).toHaveText('Thêm món không thành công, kiểm tra lại mạng!')
  expect(dropped).toBe(1)
  await expect(sheet.locator('div.grid button').first()).toBeDisabled()
  await expect(sheet.getByRole('button', { name: `Thêm ${name}` })).toBeDisabled()
  await page.screenshot({ path: info.outputPath('mang-yeu.png') })
  await sheet.getByRole('button', { name: 'Thêm, không in' }).click()
  await expect(sheet).toHaveCount(0)
  const row = bill(page).locator('li').filter({ hasText: name })
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('x2')
})

test('đóng hộp lúc chưa rõ đã lưu → POS nhắc xem lại bill', async ({ page }) => {
  await openBill(page)
  const sheet = await openAdd(page)
  await pick(page, sheet, 1)
  let on = true
  await page.route('**/admin/pos**', (route) => on && route.request().method() === 'POST' ? route.abort('internetdisconnected') : route.continue())
  await sheet.getByRole('button', { name: 'Thêm, không in' }).click()
  await expect(sheet.getByRole('alert')).toContainText('Thêm món không thành công, kiểm tra lại mạng!')
  on = false
  await sheet.getByRole('button', { name: 'Đóng' }).first().click()
  await expect(sheet).toHaveCount(0)
  await expect(page.getByText('Chưa rõ món vừa gửi đã lưu hay chưa. Xem lại bill trước khi thêm tiếp.')).toBeVisible()
})

// Đúng cảnh anh Tú gặp ở Test 2: tắt mạng cả trình duyệt. Bản chạy thử bật bảng lỗi mỗi khi có console.error.
test('rút mạng thật: câu báo hiện trong hộp, không bật bảng lỗi; có mạng lại bấm lần nữa thì món vào đúng một lần', async ({ page, context }, info) => {
  const errors: string[] = []
  page.on('console', (m) => { if (m.type() === 'error' && /TypeError|Failed to fetch/.test(m.text())) errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`))
  await openBill(page)
  const sheet = await openAdd(page)
  const seeded = (await bill(page).locator('li').first().innerText()).split('\n')[0].trim()
  const name = await pick(page, sheet, 2, [seeded])
  await context.setOffline(true)
  await sheet.getByRole('button', { name: 'Thêm & in phiếu bếp' }).click()
  await expect(sheet.getByRole('alert')).toHaveText('Thêm món không thành công, kiểm tra lại mạng!')
  await page.waitForTimeout(3_000)
  await page.screenshot({ path: info.outputPath('rut-mang.png') })
  await context.setOffline(false)
  await sheet.getByRole('button', { name: 'Thêm, không in' }).click()
  await expect(sheet).toHaveCount(0, { timeout: 30_000 })
  const row = bill(page).locator('li').filter({ hasText: name })
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('x2')
  expect(errors).toEqual([])
})

test('gộp hai lượt, ô tìm, bỏ đúng một lượt, lỗi hiện trong hộp, bill không in lý do, khôi phục', async ({ page }, info) => {
  const prints = watchPrints(page)
  await openBill(page)
  let sheet = await openAdd(page)
  const seeded = (await bill(page).locator('li').first().innerText()).split('\n')[0].trim()
  const name = await pick(page, sheet, 2, [seeded])
  await sheet.getByRole('button', { name: 'Thêm, không in' }).click()
  await expect(sheet).toHaveCount(0)
  sheet = await openAdd(page)
  expect(await pick(page, sheet, 3, [seeded])).toBe(name)
  await sheet.getByRole('button', { name: 'Thêm, không in' }).click()
  await expect(sheet).toHaveCount(0)

  const merged = bill(page).getByRole('button', { expanded: false }).filter({ hasText: name })
  await expect(merged).toContainText('x5')
  await merged.click()
  await expect(bill(page).getByText(/^Ghi tay · \d\d:\d\d/)).toHaveCount(2)
  await page.screenshot({ path: info.outputPath('gop-mon.png') })

  const search = bill(page).getByRole('searchbox', { name: 'Tìm món đã gọi' })
  await search.fill('zzzz')
  await expect(bill(page).getByText('Không có món nào khớp từ khoá này.')).toBeVisible()
  await search.fill(name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase())
  await expect(bill(page).getByText(/^Đang hiện \d+\/\d+ món$/)).toBeVisible()
  await search.fill('')

  // Bỏ lượt x3: lần đầu mất mạng → lỗi ngay trong hộp, lý do giữ nguyên.
  const pay = bill(page).getByRole('button', { name: /^Thanh toán · / })
  const before = num(await pay.innerText())
  await bill(page).getByRole('button', { name: new RegExp(`^Điều chỉnh ${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} · Ghi tay`) }).last().click()
  await page.getByRole('menuitem', { name: 'Bỏ món' }).click()
  const box = dialog(page, 'Bỏ món:')
  await expect(box).toContainText('×3')
  await page.screenshot({ path: info.outputPath('hop-ly-do.png') })
  await box.getByRole('button', { name: 'Hết đồ' }).click()
  let off = true
  await page.route('**/admin/pos**', (route) => off && route.request().method() === 'POST' ? route.abort('internetdisconnected') : route.continue())
  await box.getByRole('button', { name: 'Bỏ món', exact: true }).click()
  await expect(box.getByRole('alert')).toHaveText('Lỗi kết nối. Kiểm tra lại bill trước khi thao tác tiếp.')
  await expect(box.getByRole('button', { name: 'Hết đồ' })).toHaveAttribute('aria-pressed', 'true')
  await page.screenshot({ path: info.outputPath('hop-ly-do-loi.png') })
  off = false
  await box.getByRole('button', { name: 'Bỏ món', exact: true }).click()
  await expect(box).toHaveCount(0)
  const rows = bill(page).locator('li').filter({ hasText: name })
  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: 'x2' })).toHaveCount(1)
  await expect(rows.filter({ hasText: 'Hết đồ' })).toContainText(/Ghi tay · \d\d:\d\d/)
  await page.screenshot({ path: info.outputPath('sau-khi-bo.png') })
  const after = num(await pay.innerText())
  expect(after).toBeLessThan(before)

  // Bill khách: món đã bỏ không in (còn đúng lượt x2), không ghi lý do.
  await bill(page).getByRole('button', { name: 'In tạm tính' }).click()
  await expect.poll(() => prints.length).toBe(1)
  const other = await page.context().newPage()
  await other.goto(prints[0])
  await expect(other.locator('.bill .row .name').filter({ hasText: name })).toHaveCount(1)
  await expect(other.locator('body')).not.toContainText('BỎ')
  await expect(other.locator('body')).not.toContainText('Hết đồ')
  await other.screenshot({ path: info.outputPath('bill-khach.png'), fullPage: true })
  await other.close()

  // Màn thanh toán gộp giống vậy; quay lại khôi phục → tiền về như cũ.
  await pay.click()
  await expect(page.getByText('Món đã dùng & điều chỉnh')).toBeVisible()
  await page.screenshot({ path: info.outputPath('thanh-toan.png') })
  await rows.filter({ hasText: 'Hết đồ' }).getByRole('button', { name: /^Điều chỉnh/ }).click()
  await page.getByRole('menuitem', { name: 'Khôi phục' }).click()
  await expect(rows.filter({ hasText: 'x5' })).toHaveCount(1)
})

test('bố cục: hộp thêm món và dòng gộp vừa màn hình, không bị cắt', { tag: '@layout' }, async ({ page }, info) => {
  await openBill(page)
  const seeded = (await bill(page).locator('li').first().innerText()).split('\n')[0].trim()
  let name = ''
  for (const times of [2, 3]) {
    const sheet = await openAdd(page)
    name = await pick(page, sheet, times, [seeded])
    for (const label of ['Thêm, không in', 'Thêm & in phiếu bếp']) await expect(sheet.getByRole('button', { name: label })).toBeInViewport({ ratio: 1 })
    await page.screenshot({ path: info.outputPath('hop-them-mon.png') })
    await sheet.getByRole('button', { name: 'Thêm, không in' }).click()
    await expect(sheet).toHaveCount(0)
    // Thông báo "Đã thêm món" còn hiện thì nút tiền vẫn phải bấm được (trial = kiểm bấm trúng, không bấm thật).
    await expect(page.getByText('Đã thêm món', { exact: true }).last()).toBeVisible()
    await page.screenshot({ path: info.outputPath('thong-bao.png') })
    for (const label of [/^Thanh toán · /, 'In tạm tính']) await bill(page).getByRole('button', { name: label }).click({ trial: true, timeout: 1_500 })
  }
  const row = bill(page).getByRole('button', { expanded: false }).filter({ hasText: name })
  await expect(row).toContainText('x5')
  await row.click()
  const menus = bill(page).getByRole('button', { name: /^Điều chỉnh .* · Ghi tay/ })
  await expect(menus).toHaveCount(2)
  await menus.last().scrollIntoViewIfNeeded()
  await expect(menus.last()).toBeInViewport({ ratio: 1 })
  await menus.last().click()
  await expect(page.getByRole('menuitem', { name: 'Bỏ món' })).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: info.outputPath('gop-mon-menu.png') })
  await page.getByRole('menuitem', { name: 'Bỏ món' }).click()
  await expect(dialog(page, 'Bỏ món:').getByRole('button', { name: 'Bỏ món', exact: true })).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: info.outputPath('hop-ly-do.png') })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Trang bị tràn ngang').toBe(true)
})

/** Tài khoản nhân viên phục vụ của Bảo Lương gọi món cho một bàn trống (hoặc gọi thêm ở `onTable`), đúng RPC màn /staff dùng. */
async function staffOrder(onTable?: string) {
  const admin = serviceClient()
  const { storeId, tableIds } = readRunState()
  const { data: op } = await admin.from('mevo_operators').select('user_id, display_name').eq('store_id', storeId).eq('role', 'store_staff').eq('is_active', true).limit(1).single()
  const { data: account } = await admin.auth.admin.getUserById(op!.user_id)
  const { data: link } = await admin.auth.admin.generateLink({ type: 'magiclink', email: account.user!.email! })
  const { data: login } = await anonClient().auth.verifyOtp({ type: 'magiclink', token_hash: link.properties!.hashed_token })
  const { data: busy } = await admin.from('table_sessions').select('table_id').eq('store_id', storeId).eq('status', 'open')
  const { data: tables } = await admin.from('tables').select('id, table_number').eq('store_id', storeId).eq('is_active', true).order('table_number')
  const used = new Set((busy ?? []).map((r) => r.table_id as string))
  const items = [{ menu_item_id: await simpleMenuItemId(admin, storeId), quantity: 1, note: null, topping_ids: [], variant_id: null }]
  let error = 'không có bàn trống'
  for (const t of tables ?? []) {
    if (onTable ? t.id !== onTable : used.has(t.id) || tableIds.includes(t.id)) continue
    const res = await userClient(login.session!).rpc('staff_create_order', { p_table_id: t.id, p_items: items, p_payment_method: 'cash', p_client_request_id: randomUUID(), p_note: null })
    if (res.error) { error = res.error.message; continue }
    await recordOpenSessionOnTable(t.id)
    return { tableId: t.id as string, name: (op!.display_name as string | null)?.trim() || 'Nhân viên phục vụ' }
  }
  throw new Error(`Không tạo được lượt nhân viên: ${error}`)
}

test('tên người gọi: lượt chờ duyệt, phiếu bếp, lịch sử, món thu ngân thêm; khách QR giữ nhãn cũ', async ({ page }, info) => {
  const prints = watchPrints(page)
  const { tableId, name } = await staffOrder()
  await page.goto('/admin/pos')
  await page.getByRole('tab', { name: 'Sơ đồ', exact: true }).click()
  const queue = page.locator('aside[aria-label="Việc cần xử lý"]')
  await expect(queue.getByText(`NV: ${name}`).first()).toBeVisible({ timeout: 60_000 })
  await expect(queue.getByText('QR khách tại bàn').first()).toBeVisible()
  await page.screenshot({ path: info.outputPath('ten-viec-can-xu-ly.png') })

  await page.locator(`button[data-table-id="${tableId}"]`).click()
  await bill(page).getByRole('tab', { name: /^Lượt gọi/ }).click()
  await expect(bill(page).getByText(`NV: ${name}`)).toBeVisible()
  await page.screenshot({ path: info.outputPath('ten-luot-goi-moi.png') })
  await bill(page).getByRole('button', { name: 'Duyệt & in bếp' }).click()
  await expect.poll(() => prints.length).toBe(1)

  // Lịch sử duyệt nằm cùng tab: lượt vừa duyệt, rồi một lượt mới (đứng trên), rồi từ chối nó.
  const decided = bill(page).getByRole('region', { name: 'Lịch sử duyệt' })
  await expect(decided.locator('li')).toHaveCount(1)
  await expect(decided.locator('li').first()).toContainText(/Đã duyệt lúc \d\d:\d\d · /)
  await staffOrder(tableId)
  const waiting = bill(page).getByRole('list', { name: 'Lượt chờ duyệt' })
  await expect(waiting).toBeVisible({ timeout: 60_000 })
  expect((await waiting.boundingBox())!.y).toBeLessThan((await decided.boundingBox())!.y)
  await page.screenshot({ path: info.outputPath('luot-goi-moi-tren-lich-su.png') })
  await waiting.getByRole('button', { name: 'Từ chối lượt' }).click()
  const reject = page.locator('dialog[open]')
  await reject.getByText('Hết đồ', { exact: true }).click()
  await reject.locator('button').last().click()
  await expect(decided.locator('li')).toHaveCount(2)
  await expect(decided.locator('li').first()).toContainText(/Đã từ chối lúc \d\d:\d\d · .*Hết đồ/)
  await page.screenshot({ path: info.outputPath('luot-goi-lich-su.png') })

  const slip = await page.context().newPage()
  await slip.goto(prints[0])
  await expect(slip.locator('.lien').first()).toContainText(`NV: ${name}`)
  await slip.screenshot({ path: info.outputPath('ten-phieu-bep.png'), fullPage: true })

  const sheet = await openAdd(page)
  await pick(page, sheet, 1)
  await sheet.getByRole('button', { name: 'Thêm & in phiếu bếp' }).click()
  await expect(sheet).toHaveCount(0)
  await expect.poll(() => prints.length).toBe(2)
  await slip.goto(prints[1])
  await expect(slip.locator('.lien')).toHaveCount(1)
  await expect(slip.locator('.lien')).toContainText('Thu ngân: Chủ quán')

  await bill(page).getByRole('tab', { name: 'Lịch sử' }).click()
  await expect(bill(page).getByText(name).first()).toBeVisible()
  await page.screenshot({ path: info.outputPath('ten-lich-su.png') })
})

test('khách đặt đã đến: ô Sơ đồ, Timeline, hoá đơn cùng hiện đang phục vụ + tên + số khách, dù chưa gọi món', async ({ page }, info) => {
  const e2e = new Set(readRunState().tableIds)
  const customer = e2eCustomerName('đã đến')
  await page.goto('/admin/pos')
  await page.getByRole('tab', { name: 'Sơ đồ', exact: true }).click()
  const free = page.locator('button[data-table-id][data-visual-state="free"]')
  await expect(free.first()).toBeVisible({ timeout: 60_000 })
  const table = (await free.evaluateAll((els) => els.map((e) => ({ id: e.getAttribute('data-table-id')!, label: e.getAttribute('aria-label') ?? '' }))))
    .find((t) => !e2e.has(t.id) && t.label.endsWith(': Trống'))!
  const name = table.label.slice(0, -': Trống'.length)

  await page.getByRole('button', { name: 'Đặt bàn', exact: true }).click()
  const form = dialog(page, 'Đặt bàn')
  await form.getByRole('button', { name, exact: true }).click()
  await form.getByLabel('Tên khách').fill(customer)
  await form.getByLabel('Số điện thoại').fill('0900000000')
  await form.getByLabel('Số khách').fill('6')
  const at = new Date(Math.ceil((Date.now() + 30 * 60_000) / 300_000) * 300_000 + 7 * 3_600_000).toISOString().slice(0, 16)
  await form.getByLabel('Giờ đến').fill(at)
  await form.getByRole('button', { name: 'Tạo đặt bàn' }).click()
  await expect(form).toHaveCount(0)
  expect(await recordReservationByName(customer)).toBe(1)

  await page.locator('aside[aria-label="Tiếp nhận khách"]').getByRole('button', { name: 'Khách đã đến · mở mâm' }).click()
  const tile = page.locator(`button[data-table-id="${table.id}"]`)
  await expect(tile).toHaveAttribute('data-visual-state', 'serving', { timeout: 30_000 })
  await recordOpenSessionOnTable(table.id)
  await expect(tile).toHaveAttribute('aria-label', `${name}: Đang phục vụ, ${customer} · 6 khách`)
  await expect(tile).toContainText('· 6 khách')
  await page.screenshot({ path: info.outputPath('da-den-so-do.png') })
  if (!await bill(page).isVisible()) await tile.click()
  await expect(bill(page)).toContainText(`${customer} · 6 khách`)
  await page.screenshot({ path: info.outputPath('da-den-hoa-don.png') })

  await page.getByRole('tab', { name: 'Timeline', exact: true }).click()
  const bar = page.getByRole('button', { name: new RegExp(`${customer} \\(6K\\)`) })
  await expect(bar).toBeVisible()
  await bar.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('da-den-timeline.png') })
  await page.getByRole('tab', { name: 'Danh sách', exact: true }).click()
  await expect(page.getByRole('row').filter({ hasText: customer })).toContainText('Đang phục vụ')
})
