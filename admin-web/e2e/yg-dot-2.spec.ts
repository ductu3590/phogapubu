// Yên Garden Đợt 2: Sơ đồ POS theo khu và làn, tên khách + ghi chú của bàn (mig 159–162). Chạy trên Bảo Lương.
// 18 bàn E2E được xếp thành 6 làn × 3 bàn (bằng số làn của Yên Garden) để đo bố cục; chúng KHÔNG nhận phiên / đặt bàn (luật
// trong seed.ts) nên kịch bản có khách dùng bàn thật đang trống, global-teardown đóng / huỷ hết.
// Phiếu in: Bảo Lương in qua MEVO In nên phải ép sang chế độ trình duyệt, không thì phiếu thử ra máy in thật (như yg-dot-1).
import { test as base, expect, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test'
import type { Session } from '@supabase/supabase-js'
import {
  anonClient, busyTableIds, E2E_AREA_NAME, E2E_TABLE_COUNT, e2eCustomerName, e2eTableName, openWalkInSession, ownerSession, readRunState,
  recordOpenSessionOnTable, recordReservationByName, recordTouchedTable, serviceClient, sessionCookies, userClient,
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

// ---------- 6 làn × 3 bàn ----------

/** Cột của ba bàn ở từng làn. Làn đầu và làn cuối tới cột 10 (11 cột) như làn dài của Yên Garden. */
const LANES = [[0, 1, 10], [0, 1, 2], [0, 1, 2], [0, 1, 2], [0, 1, 2], [0, 9, 10]]

/** Ghi toạ độ 18 bàn E2E; null = trả về chưa xếp chỗ như lúc seed. */
async function placeE2eTables(lanes: number[][] | null) {
  const { storeId, tableIds } = readRunState()
  const admin = serviceClient()
  for (const [i, id] of tableIds.entries()) {
    const at = lanes ? { pos_x: lanes[Math.floor(i / 3)][i % 3], pos_y: Math.floor(i / 3) } : { pos_x: null, pos_y: null }
    const { error } = await admin.from('tables').update(at).eq('store_id', storeId).eq('id', id)
    if (error) throw new Error(`Không ghi được chỗ của bàn E2E: ${error.message}`)
  }
}

test.beforeAll(async () => { await placeE2eTables(LANES) })
test.afterAll(async () => { await placeE2eTables(null) })

const browserPrint = (context: BrowserContext) =>
  context.route('**/rest/v1/rpc/get_print_mode*', (route) => route.fulfill({ json: 'browser' }))

test.beforeEach(async ({ context }) => { await browserPrint(context) })

// ---------- Định vị + thao tác ----------

const tiles = (page: Page) => page.locator('button[data-table-id]')
const tileById = (page: Page, id: string) => page.locator(`button[data-table-id="${id}"]`)
const bill = (page: Page) => page.locator('aside[aria-label="Bill"]')
const dialog = (page: Page, text: string | RegExp) => page.locator('dialog[open]').filter({ hasText: text })
const infoDialog = (page: Page) => dialog(page, 'Tên khách và ghi chú · ')
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })

type Table = { id: string; name: string }

async function openFloor(page: Page) {
  await page.goto('/admin/pos')
  await tab(page, 'Sơ đồ').click()
  await expect(tiles(page).first()).toBeVisible({ timeout: 60_000 })
}

/** Lọc khu E2E, vẫn vẽ theo làn. */
async function openE2eArea(page: Page) {
  await openFloor(page)
  await page.getByRole('combobox', { name: 'Lọc theo khu' }).selectOption({ label: `${E2E_AREA_NAME} (${E2E_TABLE_COUNT})` })
  await expect(tiles(page)).toHaveCount(E2E_TABLE_COUNT)
}

async function freeRealTables(page: Page, n: number, named = /./): Promise<Table[]> {
  const e2e = new Set(readRunState().tableIds)
  const all = await tiles(page).evaluateAll((els) => els.map((e) => ({ id: e.getAttribute('data-table-id')!, label: e.getAttribute('aria-label') ?? '' })))
  const busy = await busyTableIds()
  const free = all.filter((t) => !e2e.has(t.id) && !busy.has(t.id) && t.label.endsWith(': Trống')).map((t) => ({ id: t.id, name: t.label.slice(0, -': Trống'.length) })).filter((t) => named.test(t.name))
  expect(free.length, `Cần ${n} bàn thật đang trống ở Bảo Lương`).toBeGreaterThanOrEqual(n)
  return free.slice(0, n)
}

/** Mở phiên khách lẻ ở n bàn thật đang trống rồi về lại Sơ đồ. */
async function openSessions(page: Page, n: number, named?: RegExp): Promise<(Table & { sessionId: string })[]> {
  await openFloor(page)
  const picked: (Table & { sessionId: string })[] = []
  for (const t of await freeRealTables(page, n, named)) {
    // Ghi bàn TRƯỚC: máy chủ mở bàn xong mà mất phản hồi thì teardown vẫn đóng được phiên.
    recordTouchedTable(t.id)
    picked.push({ ...t, sessionId: await openWalkInSession(t.id) })
  }
  await openFloor(page)
  for (const t of picked) await expect(tileById(page, t.id)).not.toHaveAttribute('data-visual-state', 'free')
  return picked
}

/** Bấm bàn → bút chì trên bill → hộp "Tên khách và ghi chú". */
async function openInfo(page: Page, table: Table) {
  await tileById(page, table.id).click()
  await bill(page).getByRole('button', { name: 'Sửa tên khách và ghi chú' }).click()
  await expect(infoDialog(page)).toContainText(table.name)
  return infoDialog(page)
}

const vnInput = (ms: number) => new Date(Math.ceil(ms / 300_000) * 300_000 + 7 * 3_600_000).toISOString().slice(0, 16)

async function createReservation(page: Page, customer: string, table?: Table) {
  await page.getByRole('button', { name: 'Đặt bàn', exact: true }).click()
  const form = dialog(page, 'Đặt bàn')
  if (table) await form.getByRole('button', { name: table.name, exact: true }).click()
  await form.getByLabel('Tên khách').fill(customer)
  await form.getByLabel('Số điện thoại').fill('0900000000')
  await form.getByLabel('Số khách').fill('6')
  if (table) await form.getByLabel('Giờ đến').fill(vnInput(Date.now() + 30 * 60_000))
  await form.getByRole('button', { name: 'Tạo đặt bàn' }).click()
  await expect(form).toHaveCount(0)
  expect(await recordReservationByName(customer), 'Đặt bàn vừa tạo phải có trong DB').toBe(1)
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

/** Mở màn Bàn của nhân viên trên điện thoại, đăng nhập bằng tài khoản nhân viên phục vụ. */
async function openStaffTables(browser: Browser, info: TestInfo, errors: string[]) {
  const baseURL = info.project.use.baseURL!
  const context = await browser.newContext({
    baseURL, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh', viewport: { width: 375, height: 812 },
    storageState: { cookies: sessionCookies(await staffSession(), baseURL), origins: [] },
  })
  await browserPrint(context)
  const page = await context.newPage()
  watchConsole(page, errors)
  await page.goto('/staff/tables')
  return page
}

async function openStaffInfo(page: Page, table: Table & { sessionId: string }) {
  const row = page.locator(`[id="session-${table.sessionId}"]`)
  await expect(row).toBeVisible({ timeout: 60_000 })
  await row.getByRole('button', { name: 'Thao tác khác' }).click()
  await page.getByRole('button', { name: 'Tên khách và ghi chú' }).click()
  await expect(infoDialog(page)).toContainText(table.name)
  return { row, box: infoDialog(page) }
}

/** Giữ yêu cầu lưu có chứa `marker` lại cho tới khi gọi release() (mạng quán chậm). */
async function holdSave(page: Page, marker: string) {
  let release = () => {}
  const gate = new Promise<void>((resolve) => { release = resolve })
  const state = { held: 0, release: () => release() }
  await page.route((url) => /^\/(admin\/pos|staff\/tables)$/.test(url.pathname), async (route) => {
    const r = route.request()
    if (r.method() === 'POST' && (r.postData() ?? '').includes(marker)) { state.held++; await gate }
    await route.continue()
  })
  return state
}

/** Năm lần Esc liền nhau: Chrome chỉ cho chặn lần đầu, lần sau tự đóng <dialog> nếu không chặn từ phím. */
async function pressEscFiveTimes(page: Page) {
  for (let i = 0; i < 5; i++) await page.keyboard.press('Escape')
}

/** Đang lưu: nút X, năm lần Esc và bấm ra nền đều không đóng hộp, chữ đã gõ còn nguyên. */
async function expectLockedWhileSaving(page: Page, box: Locator, name: string, note: string) {
  await box.getByRole('button', { name: 'Đóng' }).first().click()
  await expect(box).toBeVisible()
  await pressEscFiveTimes(page)
  await page.waitForTimeout(200) // trình duyệt tự đóng là việc xảy ra sau lần bấm, đợi rồi mới kiểm
  await expect(box).toBeVisible()
  await page.mouse.click(4, 4)
  await expect(box).toBeVisible()
  await expect(box.getByLabel('Tên khách')).toBeDisabled()
  await expect(box.getByLabel('Tên khách')).toHaveValue(name)
  await expect(box.getByLabel('Ghi chú')).toHaveValue(note)
}

/** Mở Sơ đồ khu E2E với phiên GIẢ thêm vào phản hồi máy chủ, chỉ trong trình duyệt này: không ghi gì xuống quán. */
async function fakeSessions(page: Page, patches: Record<string, unknown>[]) {
  const { tableIds } = readRunState()
  const now = new Date().toISOString()
  const fakes = patches.map((patch, i) => ({
    session_id: `00000000-0000-4000-8000-00000000000${i}`, table_id: tableIds[i], table_number: e2eTableName(i + 1),
    tables: [{ id: tableIds[i], table_number: e2eTableName(i + 1) }], is_open_ordering: false, status: 'open', close_reason: null,
    opened_at: now, opened_by: 'staff', last_activity_at: now, has_host: false, needs_review: false, order_count: 0, cooking_count: 0,
    total: 100_000, unpaid_total: 100_000, idle_timeout_minutes: 420, orders: [], ...patch,
  }))
  await page.route('**/rest/v1/rpc/list_open_table_sessions*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: [...(await response.json()) as unknown[], ...fakes] })
  })
  await openE2eArea(page)
  // Lần vẽ đầu là dữ liệu máy chủ thật (chưa có phiên giả): đợi lượt đọc từ trình duyệt rồi mới bấm.
  for (const f of fakes) await expect(tileById(page, f.table_id)).not.toHaveAttribute('data-visual-state', 'free')
  return fakes
}

function report(info: TestInfo, text: string) {
  info.annotations.push({ type: 'số đo', description: text })
  console.log(`[e2e] ${info.project.name} — ${text}`)
}

const noSidewaysScroll = (page: Page) => page.evaluate(() => {
  const box = document.querySelector('button[data-table-id]')!.closest('.overflow-auto')!
  return { page: document.documentElement.scrollWidth - document.documentElement.clientWidth, floor: box.scrollWidth - box.clientWidth }
})

// =====================================================================================================
// Bố cục
// =====================================================================================================

test('làn: 6 hàng bàn thành 6 làn, đủ 18 ô, không cuộn ngang; màn quầy 1920 giữ đúng cột', { tag: '@layout' }, async ({ page }, info) => {
  const { tableIds } = readRunState()
  await openE2eArea(page)
  const lanes = page.locator(`section[aria-label="${E2E_AREA_NAME}"] [data-lane]`)
  await expect(lanes).toHaveCount(6)
  expect(await lanes.evaluateAll((els) => els.map((el) => [...el.querySelectorAll('button[data-table-id]')].map((t) => t.getAttribute('data-table-id')))))
    .toEqual(LANES.map((_, y) => tableIds.slice(y * 3, y * 3 + 3)))
  expect(await noSidewaysScroll(page)).toEqual({ page: 0, floor: 0 })
  await page.screenshot({ path: info.outputPath('lan.png') })

  const boxes = await tiles(page).evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { left: r.left, width: r.width } }))
  const width = boxes[0].width
  report(info, `ô rộng ${width.toFixed(1)}px`)
  expect(boxes.every((b) => Math.abs(b.width - width) < 0.5), 'Mọi ô rộng bằng nhau').toBe(true)
  expect(width).toBeGreaterThanOrEqual(104)
  if (info.project.name !== 'desktop-1920') return // màn hẹp: làn dài xếp lần lượt và xuống dòng

  // Cột x cách cột 0 đúng x lần (ô + khe 8px), ở mọi làn → bàn thẳng hàng dọc, chỗ trống giữa hai bàn giữ nguyên.
  boxes.forEach((b, i) => {
    const x = LANES[Math.floor(i / 3)][i % 3]
    expect(Math.abs(b.left - (boxes[0].left + x * (width + 8))), `Bàn thứ ${i + 1} phải ở cột ${x}`).toBeLessThan(1)
  })
  expect(Math.abs(boxes[2].left - boxes[1].left - 9 * (width + 8)), 'Ô cột 10 cách ô cột 1 đúng 9 cột').toBeLessThan(1)
  expect(new Set(await lanes.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height)))).toEqual(new Set([120]))
})

// Yên Garden: 6 làn chia 4 khu. Ở đây có 6 làn trong MỘT khu, nên cộng thêm phần 3 đường ngăn khu cao hơn đường ngăn làn.
test('vừa màn 1920: 6 làn / 4 khu của Yên Garden nằm gọn, không phải cuộn dọc', { tag: '@wide-layout' }, async ({ page }, info) => {
  await openFloor(page)
  await expect(page.locator('aside[aria-label="Việc cần xử lý"]')).toBeVisible()
  // Đường ngăn khu đo ở "Tất cả khu" (có nhiều khu), rồi mới lọc Khu E2E.
  const areaGap = await page.locator('section[data-area-id]').evaluateAll((els) => els[1].getBoundingClientRect().top - els[0].getBoundingClientRect().bottom)
  await openE2eArea(page)
  const m = await page.locator(`section[aria-label="${E2E_AREA_NAME}"]`).evaluate((el) => {
    const box = el.closest('.overflow-auto') as HTMLElement
    const css = getComputedStyle(box)
    const lanes = [...el.querySelectorAll('[data-lane]')].map((l) => l.getBoundingClientRect())
    // Quán đang có bàn hết hạn còn nợ thì POS thêm thanh đỏ (~49px) ngay trên sơ đồ: đo như lúc không có thanh đó.
    const bar = box.previousElementSibling
    const debtBar = bar?.getAttribute('role') === 'alert' ? bar.getBoundingClientRect().height : 0
    return {
      debtBar,
      clientH: box.clientHeight + debtBar,
      room: box.clientHeight + debtBar - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom),
      sixLanes: el.getBoundingClientRect().height,
      laneGap: lanes[1].top - lanes[0].bottom,
      scrolls: box.scrollHeight > box.clientHeight + debtBar,
    }
  })
  const need = m.sixLanes + 3 * (areaGap - m.laneGap)
  const text = `vùng Sơ đồ cao ${m.clientH}px, trừ lề còn ${m.room}px; 6 làn cao ${m.sixLanes}px, ngăn làn ${m.laneGap}px, ngăn khu ${areaGap}px → Yên Garden cần ${need}px, dư ${m.room - need}px${m.debtBar ? ` (không kể thanh bàn hết hạn ${m.debtBar}px đang hiện)` : ''}`
  report(info, text)
  await page.screenshot({ path: info.outputPath('vua-man.png') })
  expect(m.scrolls, text).toBe(false)
  expect(need, text).toBe(781) // 6×120 + 2×11 + 3×13
  expect(need, text).toBeLessThanOrEqual(m.room)
})

test('tên khách, số khách và ghi chú nằm gọn trên ô bàn ở cả ba cỡ màn', { tag: '@layout' }, async ({ page }, info) => {
  const [a, b] = await openSessions(page, 2)
  const owner = userClient(await ownerSession())
  for (const [t, name, note] of [[a, 'Anh Hùng', 'Khách quen, ngồi ngoài trời'], [b, 'Công ty Cổ phần Thương mại Tây Bắc', '']] as const) {
    const { error } = await owner.rpc('set_session_info', { p_session_id: t.sessionId, p_customer_name: name, p_note: note })
    expect(error).toBeNull()
  }
  const first = tileById(page, a.id)
  await expect(first).toHaveAttribute('aria-label', /, Anh Hùng, ghi chú: Khách quen, ngồi ngoài trời$/)
  await expect(tileById(page, b.id)).toHaveAttribute('aria-label', /, Công ty Cổ phần Thương mại Tây Bắc$/)
  await first.scrollIntoViewIfNeeded()
  await expect(first.locator('[data-band="guest"]')).toContainText('Anh Hùng')
  const icon = first.locator('[data-band="guest"] span[title]')
  await expect(icon).toHaveAttribute('title', 'Khách quen, ngồi ngoài trời')
  // So với mép ô chứ không so với màn hình: ở 375px vùng Sơ đồ chỉ cao vài chục px (hàng nút và hàng lọc chiếm chỗ).
  const cell = (await first.boundingBox())!
  const mark = (await icon.boundingBox())!
  expect(mark.width).toBeGreaterThan(0)
  expect(mark.x + mark.width, 'Biểu tượng ghi chú nằm trọn trong ô').toBeLessThanOrEqual(cell.x + cell.width)
  await expect(tileById(page, b.id).locator('[data-band="guest"] span[title]')).toHaveCount(0)
  expect(await noSidewaysScroll(page)).toEqual({ page: 0, floor: 0 })
  report(info, `vùng Sơ đồ cao ${await first.evaluate((el) => el.closest('.overflow-auto')!.clientHeight)}px`)
  await page.screenshot({ path: info.outputPath('so-do-co-khach.png') })
  if (info.project.name === 'phone') { // ảnh cho người xem: kéo màn cao lên để thấy các ô
    await page.setViewportSize({ width: 375, height: 1800 })
    await first.scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath('so-do-co-khach-man-cao.png') })
  }
})

// Số liệu dồn cục (12,5 triệu, 12 lượt chờ duyệt, tên 60 chữ) dựng bằng cách sửa phản hồi máy chủ trong trình duyệt:
// không tạo 12 đơn chờ duyệt thật ở quán.
test('ô chật không cắt số: tiền chục triệu, 12 lượt chờ duyệt, chữ trạng thái và tên bàn còn nguyên, cả ở ô 104px', async ({ page }, info) => {
  test.setTimeout(180_000)
  const [table] = await openSessions(page, 1, /^Bàn \d\d$/)
  const name = 'Công ty Trách nhiệm hữu hạn Dịch vụ Thương mại Tây Bắc Lào C'.slice(0, 60)
  const note = 'Bàn VIP, xuất hoá đơn đỏ'
  let calling = false
  let pending = true
  await page.route('**/rest/v1/rpc/list_open_table_sessions*', async (route) => {
    const response = await route.fetch()
    const rows = (await response.json()) as { session_id: string; orders: Record<string, unknown>[] }[]
    const json = rows.map((s) => s.session_id !== table.sessionId ? s : {
      ...s, guest_name: name, party_size: 24, note, total: 12_500_000, unpaid_total: 12_500_000,
      ...(pending && { order_count: 12, orders: Array.from({ length: 12 }, (_, i) => ({ ...s.orders[0], id: `e2e-${i}`, status: 'pending', order_source: 'customer_qr', needs_pos_confirmation: true, payment_received_at: null })) }),
    })
    await route.fulfill({ response, json })
  })
  await page.route('**/rest/v1/rpc/list_open_service_requests*', async (route) => {
    const response = await route.fetch()
    const rows = (await response.json()) as unknown[]
    const now = new Date().toISOString()
    const call = { id: 'e2e-call', store_id: readRunState().storeId, table_id: table.id, table_number: table.name, type: 'call_staff', session_id: table.sessionId, created_at: now, last_ping_at: now, ping_count: 1, resolved_at: null, resolved_by: null }
    await route.fulfill({ response, json: calling ? [...rows, call] : rows })
  })

  const tile = tileById(page, table.id)
  const money = '12.500.000đ'
  for (const viewport of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
    await page.setViewportSize(viewport)
    for (pending of [true, false]) for (calling of [false, true]) {
      await openFloor(page)
      await expect(tile).toHaveAttribute('aria-label', `${table.name}: ${pending ? 'Chờ duyệt · 12' : 'Đang phục vụ'}, ${name} · 24 khách${calling ? ', đang gọi nhân viên' : ''}, ghi chú: ${note}`)
      await tile.scrollIntoViewIfNeeded()
      // null = bề rộng thật của làn; 104px = ô nhỏ nhất Sơ đồ cho phép (TILE_MIN); 150px = ô rộng, chữ viết đủ.
      for (const forced of [null, 104, 150]) {
        const m = await tile.evaluate((el, { forced, texts }) => {
          (el as HTMLElement).style.width = forced ? `${forced}px` : ''
          const box = el.getBoundingClientRect()
          const visible = (e: Element) => e.getClientRects().length > 0
          const measure = (s: Element | null | undefined) => {
            if (!s) return null
            const range = document.createRange()
            range.selectNodeContents(s)
            const r = range.getBoundingClientRect() // mép của CHỮ, không phải của thẻ
            return {
              text: (s as HTMLElement).innerText, need: r.width, room: s.getBoundingClientRect().width, scroll: s.scrollWidth, client: s.clientWidth,
              clips: getComputedStyle(s).overflowX !== 'visible',
              inside: r.left >= box.left + 1 && r.right <= box.right - 1 && r.top >= box.top && r.bottom <= box.bottom,
            }
          }
          // Chữ nằm ở thẻ span trong cùng; bản viết dài / viết ngắn cùng có trong DOM, chỉ lấy bản đang hiện.
          const pick = (find: string[]) => [...el.querySelectorAll('span')].find((e) => e.childElementCount === 0 && find.includes(e.textContent ?? '') && visible(e))
          return {
            width: box.width,
            // Phần được phép cắt là tên khách; mọi phần dưới đây phải còn nguyên.
            whole: {
              tiền: measure(pick([texts.money])),
              'tên bàn': measure(pick([texts.table])),
              // Thẻ cắt chữ (truncate) bọc ngoài chữ trạng thái đang hiện.
              'chữ trạng thái': measure(pick(['Chờ duyệt', 'Duyệt', 'Đang phục vụ', 'Phục vụ'])?.closest('span.truncate')),
              ...(texts.pending ? { 'số chờ duyệt': measure(pick([' · 12'])) } : {}),
            },
            // Thẻ inline không có scrollWidth: chỉ kiểm nằm trong ô.
            count: measure(pick(['(24K)', '· 24 khách'])),
          }
        }, { forced, texts: { money, table: table.name, pending } })
        const at = `màn ${viewport.width}, ô ${m.width.toFixed(1)}px, ${pending ? 'chờ duyệt' : 'phục vụ'}, ${calling ? 'có' : 'không'} gọi NV`
        report(info, `${at}: ${Object.entries(m.whole).map(([k, p]) => `${k} "${p?.text.trim()}" ${p?.need.toFixed(1)}/${p?.room.toFixed(1)}px`).join(', ')}`)
        await tile.screenshot({ path: info.outputPath(`o-chat-${viewport.width}-${forced ?? 'that'}-${pending ? 'cho-duyet' : 'phuc-vu'}${calling ? '-goi-nv' : ''}.png`) })

        if (forced) expect(m.width, at).toBe(forced)
        else {
          expect(m.width, at).toBeGreaterThanOrEqual(104)
          expect(m.width, `${at}: phải là ô chật (dưới 140px)`).toBeLessThan(140)
        }
        const wide = forced === 150
        // Đang phục vụ mà có nhãn chuông thì ô rộng cũng viết ngắn.
        expect(m.whole['chữ trạng thái']?.text, at).toBe(pending ? (wide ? 'Chờ duyệt' : 'Duyệt') : wide && !calling ? 'Đang phục vụ' : 'Phục vụ')
        for (const [label, part] of Object.entries(m.whole)) {
          expect(part, `${at}: phải hiện ${label}`).not.toBeNull()
          expect(part!.scroll, `${at}: ${label} bị cắt`).toBeLessThanOrEqual(part!.client)
          // scrollWidth làm tròn nên sót phần cắt dưới 1px. Thẻ không cắt chữ (tiền) thì lấn nhẹ vào lề ô vẫn đọc đủ, chỉ cần nằm trong ô.
          if (part!.clips) expect(part!.need, `${at}: ${label} bị cắt (lẻ dưới 1px)`).toBeLessThanOrEqual(part!.room + 0.1)
          expect(part!.inside, `${at}: ${label} tràn ra ngoài ô`).toBe(true)
        }
        expect(m.count?.inside, `${at}: số khách phải hiện và nằm trong ô`).toBe(true)
      }
    }
  }
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

// =====================================================================================================
// Tên khách và ghi chú
// =====================================================================================================

test('thu ngân sửa tên và ghi chú ở bill → ô bàn, Timeline, Danh sách đổi; bill tạm tính và phiếu bếp không in ghi chú', async ({ page, consoleErrors }, info) => {
  const prints: string[] = []
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/print/') && r.isNavigationRequest()) prints.push(u.pathname + u.search) })
  const [table] = await openSessions(page, 1)
  const customer = e2eCustomerName('Bác Tư')
  const note = 'Ngồi cạnh hồ, mang thêm ghế trẻ em'

  const box = await openInfo(page, table)
  await box.getByLabel('Tên khách').fill(customer)
  await box.getByLabel('Ghi chú').fill(note)
  await page.screenshot({ path: info.outputPath('hop-ten-khach.png') })
  await box.getByRole('button', { name: 'Lưu' }).click()
  await expect(box).toHaveCount(0)

  const tile = tileById(page, table.id)
  await expect(tile).toHaveAttribute('aria-label', `${table.name}: Đang phục vụ, ${customer}, ghi chú: ${note}`)
  await expect(tile.locator('[data-band="guest"]')).toContainText(customer)
  await expect(tile.locator('[data-band="guest"] span[title]')).toHaveAttribute('title', note)
  await expect(bill(page)).toContainText(customer)
  await expect(bill(page).locator('[data-session-note]')).toContainText(note)
  await page.screenshot({ path: info.outputPath('bill-co-ghi-chu.png') })

  // Bill tạm tính.
  await bill(page).getByRole('button', { name: 'In tạm tính' }).click()
  await expect.poll(() => prints.length).toBe(1)
  // Gọi thêm một món thường rồi in phiếu bếp.
  await bill(page).getByRole('button', { name: 'Gọi thêm món' }).click()
  const sheet = dialog(page, 'Thêm món tay')
  const items = sheet.locator('div.grid button:not([disabled])')
  await expect(items.first()).toBeVisible()
  const send = sheet.getByRole('button', { name: 'Thêm & in phiếu bếp' })
  // Món thường vào thẳng "Món bổ sung"; món có loại / topping mở hộp lựa chọn → đóng hộp đó, thử món kế.
  const option = page.getByRole('button', { name: /^Thêm · / })
  for (let i = 0; i < await items.count(); i++) {
    await items.nth(i).click()
    await expect(option.or(sheet.getByText('Món bổ sung', { exact: true }))).toBeVisible()
    if (!await option.isVisible()) break
    await page.keyboard.press('Escape')
    await expect(option).toHaveCount(0)
  }
  await expect(send).toBeEnabled()
  await send.click()
  await expect(sheet).toHaveCount(0)
  await expect.poll(() => prints.length).toBe(2)
  const paper = await page.context().newPage()
  watchConsole(paper, consoleErrors)
  for (const [url, path] of [[prints[0], /^\/print\/bill\?/], [prints[1], /^\/print\/order\?.*slip=kitchen/]] as const) {
    expect(url).toMatch(path)
    await paper.goto(url)
    await expect(paper.locator('body')).toContainText(table.name)
    await expect(paper.locator('body')).not.toContainText(note)
    await expect(paper.locator('body')).not.toContainText('mang thêm ghế')
  }
  await paper.close()

  await tab(page, 'Timeline').click()
  await expect(page.getByRole('button', { name: new RegExp(customer) }).first()).toBeVisible()
  await tab(page, 'Danh sách').click()
  await expect(page.getByRole('row').filter({ hasText: customer })).toContainText(table.name)
})

test('đầu bill: tên dài và ghi chú 20 dòng, gộp 6 mâm → tự cuộn trong trần, ô món và nút Thanh toán vẫn bấm được trên điện thoại', async ({ page }, info) => {
  const { tableIds } = readRunState()
  const name = 'Công ty Trách nhiệm hữu hạn Dịch vụ Thương mại Tây Bắc Lào C'
  const note = `${Array.from({ length: 20 }, (_, i) => `dòng ${i + 1}`).join('\n')}\n`.padEnd(196, 'x') + 'HẾT.'
  expect([name.length, note.length]).toEqual([60, 200])
  await fakeSessions(page, [{ guest_name: name, party_size: 24, note }, ...Array.from({ length: 5 }, (_, i) => ({ guest_name: name, note: `Ghi chú mâm ${i + 2}` }))])

  const check = async (shot: string) => {
    for (const viewport of [{ width: 1366, height: 768 }, { width: 375, height: 812 }]) {
      await page.setViewportSize(viewport)
      const area = bill(page).locator('[data-bill-info]')
      const m = await area.evaluate((el) => {
        el.scrollTop = 0
        const list = [...el.closest('aside')!.children].find((c) => c.tagName === 'DIV' && getComputedStyle(c).overflowY === 'auto')!
        return { height: el.getBoundingClientRect().height, scroll: el.scrollHeight, wide: el.scrollWidth - el.clientWidth, list: list.getBoundingClientRect().height }
      })
      report(info, `${shot} ${viewport.width}px: tên + ghi chú cao ${m.height}px (nội dung ${m.scroll}px), phần món còn ${m.list}px`)
      await page.screenshot({ path: info.outputPath(`${shot}-${viewport.width}.png`) })
      expect(m.height).toBeLessThanOrEqual(96)
      expect(m.scroll).toBeGreaterThan(96)
      expect(m.wide, 'Không cuộn ngang').toBe(0)
      expect(m.list, 'Phần món còn chỗ').toBeGreaterThan(150)
      await expect(bill(page).getByText('chưa thu', { exact: false }).first()).toBeInViewport({ ratio: 1 })
      await bill(page).getByRole('button', { name: /^Thanh toán · / }).click({ trial: true })
      await area.locator('[data-session-note]').last().evaluate((el) => el.scrollIntoView({ block: 'end' }))
      await expect(area.locator('[data-session-note]').last()).toBeInViewport()
    }
    await page.setViewportSize({ width: 1366, height: 768 })
  }

  await tileById(page, tableIds[0]).click()
  await expect(bill(page).locator('[data-bill-info]')).toContainText(`${name} · 24 khách · Mở lúc `)
  await expect(bill(page).locator('[data-session-note]')).toContainText('HẾT.')
  await check('dau-bill-ghi-chu-dai')
  await bill(page).getByRole('button', { name: 'Đóng bill' }).click()

  for (const id of tableIds.slice(0, 6)) await tileById(page, id).click({ modifiers: ['ControlOrMeta'] })
  await expect(bill(page).getByRole('heading', { level: 2 })).toHaveText('Gộp bill 6 mâm')
  await expect(bill(page).locator('[data-session-note]')).toHaveCount(6)
  await expect(bill(page).locator('[data-session-note]').nth(1)).toHaveText(`${e2eTableName(2)}: Ghi chú mâm 2`)
  await check('dau-bill-gop-6')
})

test('thu ngân sửa tên, nhân viên sửa ghi chú cùng lúc → giữ cả hai, POS tự cập nhật', async ({ page, browser, consoleErrors }, info) => {
  const [table] = await openSessions(page, 1)
  const customer = e2eCustomerName('Chị Lan')
  const note = 'Sinh nhật, mang bánh lúc tám giờ'
  const staff = await openStaffTables(browser, info, consoleErrors)
  try {
    // Cả hai mở hộp TRƯỚC khi ai lưu: người lưu sau đang cầm bản cũ, không được ghi đè ô mình không sửa.
    const { row, box: staffBox } = await openStaffInfo(staff, table)
    await staffBox.getByLabel('Ghi chú').fill(note)
    await staff.screenshot({ path: info.outputPath('nhan-vien-sua.png') })
    const posBox = await openInfo(page, table)
    await posBox.getByLabel('Tên khách').fill(customer)
    await posBox.getByRole('button', { name: 'Lưu' }).click()
    await expect(posBox).toHaveCount(0)
    const tile = tileById(page, table.id)
    await expect(tile).toHaveAttribute('aria-label', `${table.name}: Đang phục vụ, ${customer}`)

    await staffBox.getByRole('button', { name: 'Lưu' }).click()
    await expect(staffBox).toHaveCount(0)
    await expect(row).toContainText(note)
    await expect(row).toContainText(customer)
    await row.scrollIntoViewIfNeeded()
    await staff.screenshot({ path: info.outputPath('nhan-vien-ban.png') })
    // Không bấm gì ở POS: ô bàn tự có ghi chú, tên còn nguyên.
    await expect(tile).toHaveAttribute('aria-label', `${table.name}: Đang phục vụ, ${customer}, ghi chú: ${note}`)
  } finally {
    await staff.context().close()
  }
})

test('đang lưu: nút X, năm lần Esc và bấm ra nền không đóng hộp, ở POS và ở màn nhân viên', async ({ page, browser, consoleErrors }, info) => {
  const [table] = await openSessions(page, 1)
  const box = await openInfo(page, table)
  await box.getByLabel('Tên khách').fill('E2E Khoa 1')
  await box.getByLabel('Ghi chú').fill('E2E-LUU-POS')
  const pos = await holdSave(page, 'E2E-LUU-POS')
  await box.getByRole('button', { name: 'Lưu' }).click()
  await expect.poll(() => pos.held).toBe(1)
  await expectLockedWhileSaving(page, box, 'E2E Khoa 1', 'E2E-LUU-POS')
  pos.release()
  await expect(box).toHaveCount(0)
  await expect(tileById(page, table.id)).toHaveAttribute('aria-label', /E2E Khoa 1, ghi chú: E2E-LUU-POS$/)

  const staff = await openStaffTables(browser, info, consoleErrors)
  try {
    const { row, box: staffBox } = await openStaffInfo(staff, table)
    await staffBox.getByLabel('Ghi chú').fill('E2E-LUU-NV')
    const held = await holdSave(staff, 'E2E-LUU-NV')
    await staffBox.getByRole('button', { name: 'Lưu' }).click()
    await expect.poll(() => held.held).toBe(1)
    await expectLockedWhileSaving(staff, staffBox, 'E2E Khoa 1', 'E2E-LUU-NV')
    held.release()
    await expect(staffBox).toHaveCount(0)
    await expect(row).toContainText('E2E-LUU-NV')
  } finally {
    await staff.context().close()
  }
})

// Phiên giả + chặn yêu cầu lưu: không giảm giá, không thu tiền thật ở quán.
test('Esc năm lần: hộp giảm giá đang lưu và hộp đặt mã PIN vẫn dùng được, màn khoá PIN vẫn che hộp', async ({ page, consoleErrors }) => {
  const [fake] = await fakeSessions(page, [{ guest_name: 'E2E Esc' }])

  // Hộp khoá cứng (dismissible=false), chưa gửi gì.
  const pin = dialog(page, 'Chọn 4 chữ số')
  await page.getByRole('button', { name: 'Đặt mã PIN và khoá màn hình' }).click()
  await expect(pin).toBeVisible()
  await pressEscFiveTimes(page)
  await page.waitForTimeout(200)
  await expect(pin).toBeVisible()
  await page.keyboard.type('1234')
  await expect(page.getByText('Bước 2/2')).toBeVisible()
  await page.keyboard.type('1234')
  const lock = page.getByRole('dialog', { name: 'Màn hình POS đang khoá' })
  await expect(lock).toBeVisible()
  await pressEscFiveTimes(page)
  await expect(lock).toBeVisible()
  await page.keyboard.type('1234')
  await expect(lock).toHaveCount(0)

  // Hộp giảm giá: chưa lưu thì Esc đóng, mở lại được.
  await tileById(page, fake.table_id).click()
  await bill(page).getByRole('button', { name: /^Thanh toán · / }).click()
  const open = bill(page).getByRole('button', { name: 'Sửa giảm giá hoá đơn' })
  const box = dialog(page, 'Giảm giá hoá đơn')
  await open.click()
  await expect(box).toBeVisible()
  await pressEscFiveTimes(page)
  await expect(box).toHaveCount(0)
  await open.click()
  await box.getByLabel('Số tiền giảm (VNĐ)').fill('10000')

  // Máy bị khoá lúc hộp đang mở (tab khác bấm khoá) và trình duyệt tự đóng hộp: không được hiện lại TRÊN màn khoá.
  const setLocked = () => page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('mevo_pos_lock_v1_'))!
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), locked: true }))
    window.dispatchEvent(new StorageEvent('storage', { key }))
  })
  await setLocked()
  await expect(lock).toBeVisible()
  await box.evaluate((el) => (el as HTMLDialogElement).close())
  await pressEscFiveTimes(page)
  await page.waitForTimeout(200)
  await expect(box).toHaveCount(0)
  await page.keyboard.type('1234')
  await expect(lock).toHaveCount(0)
  await expect(box.getByLabel('Số tiền giảm (VNĐ)')).toHaveValue('10.000')

  // Đang lưu: giữ yêu cầu, bấm Esc năm lần, rồi cắt mạng yêu cầu đó (không tới máy chủ).
  let held = 0
  let cut = () => {}
  const gate = new Promise<void>((resolve) => { cut = resolve })
  await page.route((url) => url.pathname === '/admin/pos', async (route) => {
    const r = route.request()
    if (r.method() !== 'POST' || !(r.postData() ?? '').includes(fake.session_id)) return route.fallback()
    held++
    await gate
    await route.abort()
  })
  await box.getByRole('button', { name: 'Lưu' }).click()
  await expect.poll(() => held).toBe(1)
  await pressEscFiveTimes(page)
  await page.waitForTimeout(200)
  await expect(box).toBeVisible()
  cut()
  await expect(box.getByRole('alert')).toBeVisible()
  await expect(box.getByLabel('Số tiền giảm (VNĐ)')).toHaveValue('10.000')
  await box.getByRole('button', { name: 'Bỏ qua' }).click()
  await expect(box).toHaveCount(0)
  // Lỗi mạng do chính bài này cắt.
  const others = consoleErrors.filter((e) => !e.includes('net::ERR_FAILED'))
  consoleErrors.splice(0, consoleErrors.length, ...others)
})

test('Esc ở hộp Thêm khu chỉ đóng hộp đó, trang cấu hình phía sau còn nguyên', async ({ page }) => {
  await openFloor(page)
  await page.getByRole('link', { name: 'Cài đặt' }).click()
  const config = page.getByRole('dialog', { name: 'Cài đặt' })
  await config.getByRole('link', { name: 'Sơ đồ bàn & QR' }).click()
  await config.getByRole('button', { name: 'Thêm khu' }).click()
  const area = page.locator('dialog[open]').filter({ hasText: 'Thêm khu' })
  await expect(area).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(area).toHaveCount(0)
  await page.waitForTimeout(300)
  await expect(config.getByRole('button', { name: 'Thêm khu' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(config).toHaveCount(0)
})

test('bàn đóng lúc hộp đang mở → bấm Lưu báo lỗi ngay trong hộp, chữ đang gõ còn nguyên', async ({ page }, info) => {
  const [table] = await openSessions(page, 1)
  const box = await openInfo(page, table)
  await box.getByLabel('Tên khách').fill('Cô Bảy')
  await box.getByLabel('Ghi chú').fill('Gọi lại lúc bảy giờ')
  const { error } = await userClient(await ownerSession()).rpc('close_table_session', { p_session_id: table.sessionId, p_reason: 'staff_reset', p_instrument: null })
  expect(error).toBeNull()
  // POS đã tải lại và thấy bàn trống mà hộp vẫn mở.
  await expect(tileById(page, table.id)).toHaveAttribute('data-visual-state', 'free')
  await expect(box).toBeVisible()
  await box.getByRole('button', { name: 'Lưu' }).click()
  await expect(box.getByRole('alert')).toHaveText('Bàn đã đóng, không sửa được nữa')
  await expect(box.getByLabel('Tên khách')).toHaveValue('Cô Bảy')
  await expect(box.getByLabel('Ghi chú')).toHaveValue('Gọi lại lúc bảy giờ')
  await page.screenshot({ path: info.outputPath('ban-da-dong.png') })
  await box.getByRole('button', { name: 'Đóng' }).last().click()
  await expect(box).toHaveCount(0)
})

// =====================================================================================================
// Mâm, gộp bill, đặt bàn
// =====================================================================================================

test('nhập bàn khách đặt vào bàn khách lẻ → mâm đích hiện tên và số khách', async ({ page }, info) => {
  const [target] = await openSessions(page, 1)
  const [booked] = await freeRealTables(page, 1)
  const customer = e2eCustomerName('nhập mâm')
  await createReservation(page, customer, booked)
  recordTouchedTable(booked.id) // trước khi bấm: câu kiểm bên dưới có đỏ thì teardown vẫn đóng phiên
  await page.locator('aside[aria-label="Tiếp nhận khách"]').getByRole('button', { name: 'Khách đã đến · mở mâm' }).click()
  const source = tileById(page, booked.id)
  await expect(source).toHaveAttribute('aria-label', `${booked.name}: Đang phục vụ, ${customer} · 6 khách`, { timeout: 30_000 })
  expect(await recordOpenSessionOnTable(booked.id)).not.toBeNull()

  await expect(bill(page)).toContainText(customer) // nhận khách xong POS tự mở bill
  await bill(page).getByText('Thao tác khác', { exact: true }).click()
  await bill(page).getByLabel('Nhập bàn này vào một mâm khác (gộp cả đơn)').selectOption({ label: target.name })
  // Cả hai bàn giờ là một mâm, mang tên + số khách của bàn đặt.
  for (const t of [target, booked]) await expect(tileById(page, t.id)).toHaveAttribute('aria-label', `${t.name}: Đang phục vụ, ${customer} · 6 khách`)
  await expect(tileById(page, target.id)).toContainText(/Mâm \d+/)
  await expect(tileById(page, target.id)).toContainText(/\d[\d.]*đ/)
  await page.screenshot({ path: info.outputPath('nhap-mam.png') })
})

test('vẽ theo làn vẫn ghép bàn trống, gộp bill và chọn bàn cho đặt bàn được', async ({ page }) => {
  const { tableIds } = readRunState()
  const [a, b] = await openSessions(page, 2)
  await expect(page.locator('[data-lane]').first()).toBeVisible()

  // Ghép bàn trống: hai bàn ở hai đầu của làn dài. Không bấm "Ghép thành một mâm" (bàn E2E không nhận phiên).
  await page.getByRole('button', { name: 'Ghép bàn', exact: true }).click()
  await tileById(page, tableIds[0]).click()
  await tileById(page, tableIds[2]).click()
  const merge = page.locator('aside[aria-label="Ghép bàn trống"]')
  await expect(merge.getByText('Đã chọn 2 bàn')).toBeVisible()
  await expect(merge.getByRole('button', { name: 'Ghép thành một mâm' })).toBeEnabled()
  await expect(page.locator('[data-lane]').first()).toBeVisible()
  await merge.getByRole('button', { name: 'Thoát ghép bàn', exact: true }).click()

  await tileById(page, a.id).click({ modifiers: ['ControlOrMeta'] })
  await tileById(page, b.id).click({ modifiers: ['ControlOrMeta'] })
  await expect(bill(page).getByRole('heading', { level: 2 })).toHaveText('Gộp bill 2 mâm')
  await bill(page).getByRole('button', { name: 'Đóng bill' }).click()

  await createReservation(page, e2eCustomerName('chọn bàn theo làn'))
  await page.locator('aside[aria-label="Tiếp nhận khách"]').getByRole('button', { name: 'Xác nhận & chọn bàn' }).click()
  const pick = page.locator('aside[aria-label="Xác nhận đặt bàn"]')
  await expect(pick).toBeVisible()
  await expect(page.locator('[data-lane]').first()).toBeVisible()
  const [table] = await freeRealTables(page, 1)
  await tileById(page, table.id).click()
  await expect(pick.getByText('Đã chọn 1 bàn')).toBeVisible()
  await pick.getByRole('button', { name: 'Xác nhận bàn' }).click()
  await expect(pick).toHaveCount(0)
})
