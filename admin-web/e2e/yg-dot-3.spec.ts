// Yên Garden Đợt 3 (docs/testing/yg-chinh-sua/DOT-3.md): nhân viên xin huỷ món, thu ngân duyệt ở POS, phiếu huỷ (mig 165–167).
// Chạy trên Bảo Lương; bàn thử do global-teardown đóng, không thu tiền.
// Phiếu in: ép POS sang chế độ trình duyệt như yg-dot-1, không thì phiếu thử ra máy in thật của quán. Riêng bài cuối kiểm hàng
// đợi của phần mềm in, chỉ chạy khi quán bật chế độ đó mà phần mềm in đang tắt.
import { test as base, expect, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import type { Session } from '@supabase/supabase-js'
import {
  anonClient, busyTableIds, openWalkInSession, ownerSession, readRunState, recordTouchedTable, serviceClient, sessionCookies,
  simpleMenuItemId, userClient,
} from './seed'

const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = []
      watchConsole(page, errors)
      await use(errors)
      expect(errors, 'Trang có lỗi console').toEqual([])
    },
    { auto: true },
  ],
})

function watchConsole(page: Page, errors: string[]) {
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
}

// Mỗi bài mở hai màn và có thể gặp lượt biên dịch đầu của /staff/tables, /print/void.
test.describe.configure({ timeout: 150_000 })

const PRINT_MODE = '**/rest/v1/rpc/get_print_mode*'

test.beforeEach(async ({ context }) => {
  await context.route(PRINT_MODE, (route) => route.fulfill({ json: 'browser' }))
  // Thay lệnh in bằng dấu trên trang: chạy có cửa sổ cũng không bật hộp thoại in, và biết được phiếu có tự in hay không.
  await context.addInitScript(() => { window.print = () => { document.documentElement.dataset.printed = '1' } })
})

// ---------- Dữ liệu ----------

type Bill = { tableId: string; tableName: string; sessionId: string; orderId: string; itemId: string; item: string; price: number }

/** Mở bàn thật đang trống với một món × `quantity` (thu ngân ghi tay: không cần duyệt), rồi để POS ở Sơ đồ. */
async function openTable(page: Page, quantity: number): Promise<Bill> {
  const { storeId, tableIds } = readRunState()
  await openFloor(page)
  const busy = await busyTableIds()
  const free = await page.locator('button[data-table-id][data-visual-state="free"]').evaluateAll((els) =>
    els.map((e) => ({ id: e.getAttribute('data-table-id')!, label: e.getAttribute('aria-label') ?? '' })))
  const table = free.find((t) => !tableIds.includes(t.id) && !busy.has(t.id) && t.label.endsWith(': Trống'))
  expect(table, 'Cần một bàn thật đang trống ở Bảo Lương').toBeTruthy()
  // Ghi bàn TRƯỚC: máy chủ mở bàn xong mà mất phản hồi thì teardown vẫn đóng được phiên.
  recordTouchedTable(table!.id)
  const sessionId = await openWalkInSession(table!.id, quantity)
  const { data, error } = await serviceClient()
    .from('orders').select('id, total_amount, order_items(id, item_name, item_price)').eq('store_id', storeId).eq('session_id', sessionId).single()
  if (error) throw new Error(`Không đọc được đơn vừa tạo: ${error.message}`)
  const order = data as unknown as { id: string; total_amount: number; order_items: { id: string; item_name: string; item_price: number }[] }
  const [item] = order.order_items
  expect(item.item_price, 'Món thử phải có giá thì mới kiểm được tiền').toBeGreaterThan(0)
  expect(order.total_amount).toBe(item.item_price * quantity)
  await openFloor(page)
  await expect(tile(page, table!.id)).not.toHaveAttribute('data-visual-state', 'free')
  return {
    tableId: table!.id, tableName: table!.label.slice(0, -': Trống'.length), sessionId, orderId: order.id,
    itemId: item.id, item: item.item_name, price: item.item_price,
  }
}

async function orderTotal(b: Bill): Promise<number> {
  const { data, error } = await serviceClient().from('orders').select('total_amount').eq('store_id', readRunState().storeId).eq('id', b.orderId).single()
  if (error) throw new Error(`Không đọc được tổng đơn: ${error.message}`)
  return data.total_amount as number
}

let staffLogin: Promise<Session> | null = null
/** Phiên đăng nhập của nhân viên phục vụ Bảo Lương (cách lấy như yg-dot-1). */
function staffSession(): Promise<Session> {
  staffLogin ??= (async () => {
    const admin = serviceClient()
    const { data: op } = await admin.from('mevo_operators').select('user_id').eq('store_id', readRunState().storeId).eq('role', 'store_staff').eq('is_active', true).limit(1).single()
    const { data: account } = await admin.auth.admin.getUserById(op!.user_id)
    const { data: link } = await admin.auth.admin.generateLink({ type: 'magiclink', email: account.user!.email! })
    const { data: login } = await anonClient().auth.verifyOtp({ type: 'magiclink', token_hash: link.properties!.hashed_token })
    if (!login.session) throw new Error('Không đăng nhập được tài khoản nhân viên của Bảo Lương')
    return login.session
  })()
  return staffLogin
}

// ---------- Màn POS ----------

const dong = (n: number) => n.toLocaleString('vi-VN') + 'đ'
const tile = (page: Page, tableId: string) => page.locator(`button[data-table-id="${tableId}"]`)
const bill = (page: Page) => page.locator('aside[aria-label="Bill"]')
const dialog = (page: Page, text: string) => page.locator('dialog[open]').filter({ hasText: text })
const voidCard = (page: Page, b: Bill) =>
  page.locator('aside[aria-label="Việc cần xử lý"]').getByRole('listitem').filter({ hasText: `${b.tableName} · Xin huỷ món` })

async function openFloor(page: Page) {
  await page.goto('/admin/pos')
  await page.getByRole('tab', { name: 'Sơ đồ', exact: true }).click()
  await expect(page.locator('button[data-table-id]').first()).toBeVisible({ timeout: 60_000 })
}

async function openItemMenu(page: Page, b: Bill, action: 'Số lượng' | 'Bỏ món') {
  await bill(page).getByRole('button', { name: `Điều chỉnh ${b.item}`, exact: true }).click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

/** Ghi lại các phiếu huỷ mà POS nạp vào khung ẩn. */
function watchVoidSlips(page: Page) {
  const urls: string[] = []
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname === '/print/void' && r.isNavigationRequest()) urls.push(u.pathname + u.search) })
  return urls
}

/** Đọc phiếu ngay trong khung ẩn POS vừa nạp (khung còn đó vì lệnh in đã bị thay): đúng một liên, và phiếu tự in. */
async function expectSlip(page: Page, url: string, texts: string[]) {
  const frame = page.frameLocator(`iframe[src="${url}"]`)
  await expect(frame.locator('.lien')).toHaveCount(1, { timeout: 60_000 })
  for (const text of ['HUỶ MÓN', 'Người duyệt: ', ...texts]) await expect(frame.locator('.lien')).toContainText(text)
  await expect(frame.locator('.lien')).not.toContainText('IN LẠI')
  await expect(frame.locator('html')).toHaveAttribute('data-printed', '1')
}

// ---------- Màn Bàn của nhân viên ----------

async function openStaff(browser: Browser, info: TestInfo, errors: string[], viewport = { width: 390, height: 844 }) {
  const baseURL = info.project.use.baseURL!
  const context: BrowserContext = await browser.newContext({
    baseURL, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh', viewport,
    storageState: { cookies: sessionCookies(await staffSession(), baseURL), origins: [] },
  })
  const page = await context.newPage()
  watchConsole(page, errors)
  await page.goto('/staff/tables')
  // Có tín hiệu trực tiếp rồi mới đo thời gian thẻ tự đổi.
  await expect(page.getByText('Đang cập nhật trực tiếp')).toBeVisible({ timeout: 60_000 })
  return page
}

const staffCard = (page: Page, b: Bill) => page.locator(`[id="session-${b.sessionId}"]`)
/** Dòng món trong thẻ bàn: <li> trong cùng có tên món (thẻ chỉ có một món). */
const staffLine = (page: Page, b: Bill) => staffCard(page, b).locator('li').filter({ hasText: b.item }).last()
const askButton = (page: Page, b: Bill) => staffLine(page, b).getByRole('button', { name: `Xin huỷ ${b.item}`, exact: true })

/** Mở hộp xin huỷ, chọn `quantity` trên `max`, chọn lý do, gửi. */
async function requestVoid(page: Page, b: Bill, open: Locator, quantity: number, max: number, reason: string) {
  await open.click()
  const sheet = dialog(page, `Xin huỷ: ${b.item} ×${max}`)
  await expect(sheet).toBeVisible()
  const send = sheet.getByRole('button', { name: 'Gửi xin huỷ' })
  await expect(send).toBeDisabled() // chưa chọn lý do
  for (let n = max; n > quantity; n--) await sheet.getByRole('button', { name: 'Bớt số lượng' }).click()
  if (max > 1) await expect(sheet.locator('output')).toHaveText(String(quantity))
  await sheet.getByRole('button', { name: reason, exact: true }).click()
  await send.click()
  await expect(sheet).toHaveCount(0)
  await expect(staffLine(page, b)).toContainText(`Đang xin huỷ ×${quantity}`)
}

// =====================================================================================================

test('xin huỷ 2 trên 3 → POS có thẻ → Duyệt: màn nhân viên tự đổi trong 6 giây, tiền giảm đúng hai phần', async ({ page, browser, consoleErrors }, info) => {
  const slips = watchVoidSlips(page)
  const b = await openTable(page, 3)
  const staff = await openStaff(browser, info, consoleErrors)
  try {
    await expect(staffCard(staff, b).getByText(dong(3 * b.price), { exact: true })).toBeVisible()
    await requestVoid(staff, b, askButton(staff, b), 2, 3, 'Khách đổi ý')
    await expect(staffLine(staff, b).getByRole('button')).toHaveCount(0)
    await staffCard(staff, b).scrollIntoViewIfNeeded()
    await staff.screenshot({ path: info.outputPath('nhan-vien-dang-xin.png') })
    // Mới xin thì tiền chưa đổi.
    await expect(staffCard(staff, b).getByText(dong(3 * b.price), { exact: true })).toBeVisible()
    expect(await orderTotal(b)).toBe(3 * b.price)

    // Không bấm gì ở POS: thẻ tự hiện.
    const card = voidCard(page, b)
    await expect(card).toHaveCount(1)
    await expect(card).toContainText(`${b.item} ×2 / 3`)
    await expect(card).toContainText('Lý do: Khách đổi ý')
    await expect(card).toContainText(/NV: \S|Nhân viên xin/)
    for (const name of ['Duyệt & in phiếu huỷ', 'Duyệt', 'Không duyệt']) await expect(card.getByRole('button', { name, exact: true })).toBeVisible()
    await expect(card.getByRole('button')).toHaveCount(3)
    await card.scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath('pos-the-xin-huy.png') })

    await card.getByRole('button', { name: 'Duyệt', exact: true }).click()
    const from = Date.now()
    await expect(staffLine(staff, b)).toContainText('Đã huỷ ×2', { timeout: 6_000 })
    console.log(`[e2e] màn nhân viên đổi sau ${Date.now() - from}ms`)
    await expect(staffLine(staff, b).getByText(`${b.item} ×1`, { exact: true })).toBeVisible()
    await expect(staffLine(staff, b)).not.toContainText('Đang xin huỷ')
    await expect(staffCard(staff, b).getByText(dong(b.price), { exact: true })).toBeVisible()
    await staff.screenshot({ path: info.outputPath('nhan-vien-da-huy.png') })

    await expect(card).toHaveCount(0)
    expect(await orderTotal(b)).toBe(b.price)
    await tile(page, b.tableId).click()
    await expect(bill(page).getByRole('button', { name: `Thanh toán · ${dong(b.price)}`, exact: true })).toBeVisible()
    await expect(bill(page)).toContainText('SL 3→1')
    expect(slips, 'Nút "Duyệt" không in phiếu').toEqual([])
  } finally {
    await staff.context().close()
  }
})

test('Không duyệt: nhân viên thấy "Không được duyệt", tiền giữ nguyên, xin lại được', async ({ page, browser, consoleErrors }, info) => {
  const b = await openTable(page, 2)
  const staff = await openStaff(browser, info, consoleErrors)
  try {
    await requestVoid(staff, b, askButton(staff, b), 1, 2, 'Khách gọi nhầm')
    const card = voidCard(page, b)
    await card.getByRole('button', { name: 'Không duyệt', exact: true }).click()
    await expect(staffLine(staff, b)).toContainText('Không được duyệt')
    await expect(card).toHaveCount(0)
    await expect(staffLine(staff, b).getByText(`${b.item} ×2`, { exact: true })).toBeVisible()
    expect(await orderTotal(b)).toBe(2 * b.price)
    await staffCard(staff, b).scrollIntoViewIfNeeded()
    await staff.screenshot({ path: info.outputPath('khong-duoc-duyet.png') })

    const again = staffLine(staff, b).getByRole('button', { name: `Xin lại huỷ ${b.item}`, exact: true })
    await requestVoid(staff, b, again, 2, 2, 'Lâu quá, khách không đợi')
    await expect(staffLine(staff, b)).not.toContainText('Không được duyệt')
    await expect(card).toContainText(`${b.item} ×2 / 2`)
    await expect(card).toContainText('Lý do: Lâu quá, khách không đợi')
  } finally {
    await staff.context().close()
  }
})

test('xin huỷ cả dòng → Duyệt & in phiếu huỷ: món gạch ngang, đúng một phiếu có món, số lượng, lý do', async ({ page, browser, consoleErrors }, info) => {
  const slips = watchVoidSlips(page)
  const b = await openTable(page, 2)
  const staff = await openStaff(browser, info, consoleErrors)
  try {
    await requestVoid(staff, b, askButton(staff, b), 2, 2, 'Hết đồ')
    await voidCard(page, b).getByRole('button', { name: 'Duyệt & in phiếu huỷ', exact: true }).click()
    await expect.poll(() => slips).toEqual([`/print/void?item=${b.itemId}`])
    await expectSlip(page, slips[0], [b.tableName, `${b.item} ×2`, 'Lý do: Hết đồ', 'Người xin: '])

    await expect(staffLine(staff, b).getByText('Đã huỷ', { exact: true })).toBeVisible()
    await expect(staffLine(staff, b).getByText(`${b.item} ×2`, { exact: true })).toHaveCSS('text-decoration-line', 'line-through')
    await expect(staffLine(staff, b).getByRole('button')).toHaveCount(0)
    await staffCard(staff, b).scrollIntoViewIfNeeded()
    await staff.screenshot({ path: info.outputPath('huy-ca-dong.png') })
    expect(await orderTotal(b)).toBe(0)
    expect(slips).toHaveLength(1)
  } finally {
    await staff.context().close()
  }

  // Ảnh phiếu cho người xem.
  const paper = await page.context().newPage()
  watchConsole(paper, consoleErrors)
  await paper.goto(slips[0])
  await expect(paper.locator('.lien')).toHaveCount(1)
  await paper.locator('.lien').screenshot({ path: info.outputPath('phieu-huy.png') })
  await paper.close()
})

test('thu ngân tự huỷ ở bill: giảm số lượng mới có nút in phiếu huỷ; Bỏ & in phiếu huỷ', async ({ page }, info) => {
  const slips = watchVoidSlips(page)
  const b = await openTable(page, 3)
  await tile(page, b.tableId).click()
  await expect(bill(page)).toBeVisible()

  await openItemMenu(page, b, 'Số lượng')
  const box = dialog(page, 'Sửa số lượng')
  const saveAndPrint = box.getByRole('button', { name: 'Lưu & in phiếu huỷ' })
  await expect(saveAndPrint).toHaveCount(0)
  await box.getByRole('button', { name: 'Thêm 1' }).click()
  await expect(box.getByLabel('Số lượng mới')).toHaveValue('4')
  await expect(saveAndPrint).toHaveCount(0)
  for (let i = 0; i < 2; i++) await box.getByRole('button', { name: 'Bớt 1' }).click()
  await expect(box.getByLabel('Số lượng mới')).toHaveValue('2')
  await expect(saveAndPrint).toBeVisible()
  await box.getByRole('button', { name: 'Khách gọi nhầm', exact: true }).click()
  await page.screenshot({ path: info.outputPath('hop-so-luong.png') })
  await saveAndPrint.click()
  await expect(box).toHaveCount(0)
  await expect.poll(() => slips.length).toBe(1)
  expect(slips[0]).toMatch(new RegExp(`^/print/void\\?item=${b.itemId}&change=[0-9a-f-]{36}$`))
  await expectSlip(page, slips[0], [b.tableName, `${b.item} ×1`, 'Lý do: Khách gọi nhầm'])
  // Không ai xin thì phiếu không có dòng "Người xin".
  await expect(page.frameLocator(`iframe[src="${slips[0]}"]`).locator('.lien')).not.toContainText('Người xin')
  await expect(bill(page).getByRole('button', { name: `Thanh toán · ${dong(2 * b.price)}`, exact: true })).toBeVisible()

  await openItemMenu(page, b, 'Bỏ món')
  const reason = dialog(page, `Bỏ món: ${b.item} ×2`)
  await expect(reason.getByRole('button', { name: 'Bỏ & in phiếu huỷ' })).toBeDisabled()
  await reason.getByRole('button', { name: 'Hết đồ', exact: true }).click()
  await page.screenshot({ path: info.outputPath('hop-bo-mon.png') })
  await reason.getByRole('button', { name: 'Bỏ & in phiếu huỷ' }).click()
  await expect(reason).toHaveCount(0)
  await expect.poll(() => slips.length).toBe(2)
  expect(slips[1]).toBe(`/print/void?item=${b.itemId}`)
  await expectSlip(page, slips[1], [b.tableName, `${b.item} ×2`, 'Lý do: Hết đồ'])
  await expect(bill(page).getByText(b.item, { exact: true })).toHaveCSS('text-decoration-line', 'line-through')
  expect(await orderTotal(b)).toBe(0)
})

test('lượt chưa duyệt không có nút "Xin huỷ"; lượt đã vào bill cùng bàn thì có', async ({ page, browser, consoleErrors }, info) => {
  const admin = serviceClient()
  const { storeId } = readRunState()
  const { data: settings } = await admin.from('store_workflow_settings').select('staff_order_release_policy').eq('store_id', storeId).single()
  expect(settings?.staff_order_release_policy, 'Bài này cần Bảo Lương bật "thu ngân duyệt đơn nhân viên"').toBe('pos_confirmation')

  const b = await openTable(page, 1)
  const { data: placed, error } = await userClient(await staffSession()).rpc('staff_create_order', {
    p_table_id: b.tableId, p_payment_method: 'cash', p_client_request_id: randomUUID(), p_note: null,
    p_items: [{ menu_item_id: await simpleMenuItemId(admin, storeId), quantity: 2, note: null, topping_ids: [], variant_id: null }],
  })
  expect(error, 'Nhân viên gọi thêm một lượt').toBeNull()
  expect(placed).toBeTruthy()

  const staff = await openStaff(browser, info, consoleErrors)
  try {
    const waiting = staffCard(staff, b).getByRole('listitem').filter({ hasText: 'Chờ xử lý' })
    await expect(waiting).toHaveCount(1)
    await expect(waiting).toContainText('×2')
    await expect(waiting.getByRole('button')).toHaveCount(0)
    await expect(staffCard(staff, b).getByRole('button', { name: /^Xin huỷ / })).toHaveCount(1)
    await staffCard(staff, b).scrollIntoViewIfNeeded()
    await staff.screenshot({ path: info.outputPath('luot-chua-duyet.png') })
  } finally {
    await staff.context().close()
  }
})

test('màn nhân viên 360px, tên món dài: không tràn ngang ở mọi trạng thái', async ({ page, browser, consoleErrors }, info) => {
  const b = await openTable(page, 3)
  b.item = 'Lẩu riêu cua bắp bò sườn sụn đậu hũ rau nấm các loại phần đặc biệt cho sáu người ăn kèm bún tươi'
  const { error } = await serviceClient().from('order_items').update({ item_name: b.item }).eq('id', b.itemId).eq('order_id', b.orderId)
  expect(error).toBeNull()

  const staff = await openStaff(browser, info, consoleErrors, { width: 360, height: 740 })
  const expectNoOverflow = async (label: string) => {
    await staffCard(staff, b).scrollIntoViewIfNeeded()
    await staff.screenshot({ path: info.outputPath(`360-${label}.png`) })
    const wide = await staff.evaluate((id) => {
      const list = document.getElementById(id)!.closest('.overflow-y-auto')!
      return { page: Math.max(0, document.documentElement.scrollWidth - window.innerWidth), list: list.scrollWidth - list.clientWidth }
    }, `session-${b.sessionId}`)
    expect(wide, label).toEqual({ page: 0, list: 0 })
  }
  try {
    await expect(askButton(staff, b)).toBeVisible()
    await expectNoOverflow('chua-xin')
    await askButton(staff, b).scrollIntoViewIfNeeded()
    await expect(askButton(staff, b)).toBeInViewport({ ratio: 1 })

    await askButton(staff, b).click()
    const sheet = dialog(staff, 'Xin huỷ: ')
    await expect(sheet.getByRole('button', { name: 'Gửi xin huỷ' })).toBeInViewport({ ratio: 1 })
    expect(await sheet.evaluate((el) => [el, ...el.querySelectorAll('div')].filter((x) => x.scrollWidth > x.clientWidth + 1).length), 'Hộp xin huỷ tràn ngang').toBe(0)
    await staff.screenshot({ path: info.outputPath('360-hop-xin-huy.png') })
    await sheet.getByRole('button', { name: 'Đóng' }).click()
    await expect(sheet).toHaveCount(0)

    await requestVoid(staff, b, askButton(staff, b), 2, 3, 'Khách đổi ý')
    await expectNoOverflow('dang-xin')
    const card = voidCard(page, b)
    await expect(card).toContainText(`${b.item} ×2 / 3`)
    await card.getByRole('button', { name: 'Duyệt', exact: true }).click()
    await expect(staffLine(staff, b)).toContainText('Đã huỷ ×2')
    await expectNoOverflow('da-huy')
  } finally {
    await staff.context().close()
  }
})

test('chế độ phần mềm in: Duyệt & in xếp đúng một phiếu huỷ vào hàng đợi', async ({ page, context, browser, consoleErrors }, info) => {
  const admin = serviceClient()
  const { storeId } = readRunState()
  const { data: mode, error: modeError } = await userClient(await ownerSession()).rpc('get_print_mode')
  expect(modeError).toBeNull()
  test.skip(mode !== 'agent', 'Bảo Lương không ở chế độ phần mềm in')
  const { data: agents, error: agentError } = await admin.from('print_agents').select('last_seen_at').eq('store_id', storeId)
  expect(agentError).toBeNull()
  const recent = Date.now() - 5 * 60_000
  const running = ((agents ?? []) as { last_seen_at: string | null }[]).some((a) => a.last_seen_at && new Date(a.last_seen_at).getTime() > recent)
  test.skip(running, 'MEVO In của Bảo Lương đang chạy: phiếu thử sẽ ra giấy thật')

  await context.unroute(PRINT_MODE)
  const slips = watchVoidSlips(page)
  const b = await openTable(page, 1)
  const jobs = () => admin.from('print_jobs').select('id, status, ref').eq('store_id', storeId).eq('kind', 'void_slip').eq('ref->request->>orderItemId', b.itemId)
  const staff = await openStaff(browser, info, consoleErrors)
  try {
    await requestVoid(staff, b, askButton(staff, b), 1, 1, 'Hết đồ')
    await voidCard(page, b).getByRole('button', { name: 'Duyệt & in phiếu huỷ', exact: true }).click()
    await expect(staffLine(staff, b).getByText('Đã huỷ', { exact: true })).toBeVisible()
    await expect.poll(async () => (await jobs()).data?.length).toBe(1)
    const [job] = (await jobs()).data as { status: string; ref: { request: unknown } }[]
    expect(job.status).toBe('queued')
    expect(job.ref.request).toEqual({ kind: 'void_slip', orderItemId: b.itemId, changeId: null })
    expect(slips, 'Không in thêm bằng trình duyệt').toEqual([])
  } finally {
    await staff.context().close()
    // Chỉ xoá phiếu của món vừa tạo, để phần mềm in bật lên sau đó không in ra giấy.
    const { error } = await admin.from('print_jobs').delete().eq('store_id', storeId).eq('kind', 'void_slip').eq('ref->request->>orderItemId', b.itemId)
    expect(error, 'Phải xoá được phiếu thử khỏi hàng đợi').toBeNull()
  }
})
