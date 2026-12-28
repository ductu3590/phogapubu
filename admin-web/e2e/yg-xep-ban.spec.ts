// Yên Garden: xếp bàn trên một mặt sàn chung, tự kẻ vạch (mig 163, 164). Chạy trên Bảo Lương.
//
// Lưu sơ đồ ghi lại chỗ của MỌI bàn trong quán và đổi quán sang kiểu mặt sàn chung, nên:
// - beforeAll chụp sơ đồ ra e2e/.auth/floor-snapshot.json TRƯỚC khi đụng gì; afterAll trả lại đúng từng giá trị, kể cả khi
//   có bài đỏ, rồi đọc lại đối chiếu. Trong lúc chạy, máy khác mở POS của quán sẽ thấy sơ đồ tạm của bài thử; ai sửa sơ đồ
//   lúc đó thì bị trả về bản chụp. Đừng chạy khi quán đang dùng.
// - Lượt trước bị tắt ngang (còn file chụp): bài thử dừng, không tự đè. Trả lại rồi chạy tiếp bằng E2E_FLOOR_RESTORE=1.
// - Chỉ kéo bàn E2E. Không mở, đóng hay sửa phiên, đơn, đặt bàn nào.
import fs from 'node:fs'
import path from 'node:path'
import { test as base, expect, type Page } from '@playwright/test'
import type { Session } from '@supabase/supabase-js'
import {
  dragTable, drawLine, lineKey, nearestEmptyCell, nearestTable, readFloor, readLines, readPlaces, readSnapshot, restoreFloor, writeSnapshot,
  type Floor, type Line, type Places,
} from './floor'
import { anonClient, AUTH_DIR, E2E_AREA_NAME, E2E_TABLE_COUNT, readRunState, serviceClient, sessionCookies } from './seed'

const SNAPSHOT_PATH = path.join(AUTH_DIR, 'floor-snapshot.json')
const VERTICAL: Line = { dir: 'v', at: 2, from: 0, to: 1 }
const HORIZONTAL: Line = { dir: 'h', at: 1, from: 3, to: 5 }

function watchConsole(page: Page, errors: string[]) {
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
}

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

// Các bài nối nhau: bài lưu chuyển quán sang mặt sàn chung, các bài sau xem trên đó. Một bài đỏ thì bỏ các bài sau.
test.describe.configure({ mode: 'serial' })
test.use({ viewport: { width: 1920, height: 1080 } }) // màn quầy

const floorNow = () => readFloor(serviceClient(), readRunState().storeId)

let snapshot: Floor | null = null

test.beforeAll(async () => {
  const { storeId } = readRunState()
  if (fs.existsSync(SNAPSHOT_PATH)) {
    if (process.env.E2E_FLOOR_RESTORE !== '1') {
      throw new Error(
        `Lượt trước chưa trả lại sơ đồ của quán: còn ${SNAPSHOT_PATH}. Nếu từ đó tới nay chưa ai xếp lại bàn thì chạy lại với ` +
          'E2E_FLOOR_RESTORE=1 để trả về bản chụp đó; nếu đã xếp lại rồi thì xoá file này.',
      )
    }
    await restoreFloor(serviceClient(), storeId, readSnapshot(SNAPSHOT_PATH, storeId))
    fs.rmSync(SNAPSHOT_PATH)
  }
  const floor = await floorNow()
  writeSnapshot(SNAPSHOT_PATH, storeId, floor)
  snapshot = floor
})

test.afterAll(async () => {
  if (!snapshot) return // chưa chụp được thì cũng chưa đụng gì
  test.setTimeout(300_000) // mạng chậm cũng phải trả xong, đừng để hết giờ giữa chừng
  // Bài đỏ giữa lúc đang lưu: chờ lệnh lưu đó xong hẳn rồi mới trả lại, kẻo nó ghi đè sau.
  await new Promise((resolve) => setTimeout(resolve, 2_000))
  const { storeId } = readRunState()
  const before = (await floorNow()).version
  await restoreFloor(serviceClient(), storeId, snapshot)
  const { version, ...restored } = await floorNow()
  const { version: firstVersion, ...original } = snapshot
  expect(restored, 'Sơ đồ của quán phải y như trước khi chạy').toEqual(original)
  expect(version, 'Phiên bản sơ đồ chỉ được tăng').toBeGreaterThanOrEqual(Math.max(before, firstVersion))
  fs.rmSync(SNAPSHOT_PATH)
})

// ---------- Định vị + thao tác ----------

const tiles = (page: Page) => page.locator('button[data-table-id]')
const canvas = (page: Page, kind: 'sales' | 'arrange') => page.locator(`[data-floor-canvas="${kind}"]`)
const areaSelect = (page: Page) => page.getByRole('combobox', { name: 'Lọc theo khu' })
const arrangeButton = (page: Page) => page.getByRole('button', { name: 'Xếp bàn', exact: true })
const sidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

async function openFloor(page: Page) {
  await page.goto('/admin/pos')
  await page.getByRole('tab', { name: 'Sơ đồ', exact: true }).click()
  await expect(tiles(page).first()).toBeVisible({ timeout: 60_000 })
}

async function openArrange(page: Page) {
  await arrangeButton(page).click()
  await expect(canvas(page, 'arrange')).toBeVisible()
}

async function saveArrange(page: Page) {
  await page.getByRole('button', { name: 'Lưu sơ đồ' }).click()
  await expect(page.getByText('Đã lưu sơ đồ', { exact: true })).toBeVisible()
  await expect(canvas(page, 'sales')).toBeVisible()
}

async function cancelArrange(page: Page) {
  await page.getByRole('button', { name: 'Hủy chỉnh sửa' }).click()
  await expect(canvas(page, 'arrange')).toHaveCount(0)
}

const pickTool = (page: Page, name: 'Kéo bàn' | 'Kẻ vạch') => page.getByRole('button', { name, exact: true }).click()

const placesInDb = (floor: Floor): Places => Object.fromEntries(floor.tables.filter((t) => t.is_active).map((t) => [t.id, `${t.pos_x},${t.pos_y}`]))
const areasInDb = (floor: Floor) => Object.fromEntries(floor.tables.map((t) => [t.id, t.area_id]))

/** Phiên đăng nhập thu ngân của Bảo Lương (cách lấy như tài khoản nhân viên ở yg-dot-2). */
async function cashierSession(): Promise<Session> {
  const admin = serviceClient()
  const { data: op } = await admin.from('mevo_operators').select('user_id').eq('store_id', readRunState().storeId).eq('role', 'store_cashier').eq('is_active', true).limit(1).maybeSingle()
  if (!op) throw new Error('Bảo Lương chưa có tài khoản thu ngân đang bật — cần một tài khoản để kiểm quyền')
  const { data: account } = await admin.auth.admin.getUserById(op.user_id)
  const { data: link } = await admin.auth.admin.generateLink({ type: 'magiclink', email: account.user!.email! })
  const { data: login } = await anonClient().auth.verifyOtp({ type: 'magiclink', token_hash: link.properties!.hashed_token })
  if (!login.session) throw new Error('Không đăng nhập được tài khoản thu ngân của Bảo Lương')
  return login.session
}

// =====================================================================================================

test('mở Xếp bàn thấy đủ bàn đang hoạt động; sửa rồi Hủy thì cơ sở dữ liệu không đổi gì', async ({ page }) => {
  const before = await floorNow()
  await openFloor(page)
  await openArrange(page)

  const places = await readPlaces(page, 'arrange')
  expect(Object.keys(places).sort()).toEqual(before.tables.filter((t) => t.is_active).map((t) => t.id).sort())
  expect(new Set(Object.values(places)).size, 'Mỗi bàn một ô').toBe(Object.keys(places).length)

  const [table] = readRunState().tableIds
  const target = await nearestEmptyCell(page, table)
  await dragTable(page, places[table], target)
  await expect.poll(() => readPlaces(page, 'arrange')).toEqual({ ...places, [table]: target })
  await pickTool(page, 'Kẻ vạch')
  const clear = page.getByRole('button', { name: 'Xoá hết vạch' })
  if (await clear.isEnabled()) await clear.click()
  await drawLine(page, VERTICAL)
  await expect.poll(() => readLines(page, 'arrange')).toEqual([lineKey(VERTICAL)])

  await cancelArrange(page)
  await expect(tiles(page)).toHaveCount(Object.keys(places).length)
  expect(await floorNow()).toEqual(before)
})

test('kéo bàn, đổi chỗ hai bàn, kẻ vạch dọc và ngang, lưu: màn bán hàng đúng từng ô, từng vạch', async ({ page }) => {
  const before = await floorNow()
  const { tableIds } = readRunState()
  await openFloor(page)
  await openArrange(page)
  let want = await readPlaces(page, 'arrange')

  const moved = tableIds[tableIds.length - 1]
  const target = await nearestEmptyCell(page, moved)
  await dragTable(page, want[moved], target)
  want = { ...want, [moved]: target }
  await expect.poll(() => readPlaces(page, 'arrange'), 'Kéo tới ô trống').toEqual(want)

  const a = tableIds[0]
  const b = nearestTable(want, a, tableIds)
  await dragTable(page, want[a], want[b])
  want = { ...want, [a]: want[b], [b]: want[a] }
  await expect.poll(() => readPlaces(page, 'arrange'), 'Thả lên bàn khác thì đổi chỗ').toEqual(want)

  await pickTool(page, 'Kẻ vạch')
  const clear = page.getByRole('button', { name: 'Xoá hết vạch' })
  if (await clear.isEnabled()) await clear.click()
  await drawLine(page, VERTICAL)
  await expect.poll(() => readLines(page, 'arrange')).toEqual([lineKey(VERTICAL)])
  await drawLine(page, HORIZONTAL)
  const lines = [lineKey(HORIZONTAL), lineKey(VERTICAL)]
  await expect.poll(() => readLines(page, 'arrange')).toEqual(lines)
  expect(await readPlaces(page, 'arrange'), 'Kẻ vạch không làm bàn đổi chỗ').toEqual(want)

  await saveArrange(page)
  expect(await readPlaces(page, 'sales')).toEqual(want)
  expect(await readLines(page, 'sales')).toEqual(lines)

  const after = await floorNow()
  expect(after.mode).toBe('canvas')
  expect(after.lines.map(lineKey).sort()).toEqual(lines)
  expect(placesInDb(after)).toEqual(want)
  expect(areasInDb(after), 'Kéo bàn không đổi khu').toEqual(areasInDb(before))
  expect(after.version).toBeGreaterThan(before.version)

  await openFloor(page) // tải lại trang: vẽ từ dữ liệu máy chủ
  await expect(canvas(page, 'sales')).toBeVisible()
  expect(await readPlaces(page, 'sales')).toEqual(want)
  expect(await readLines(page, 'sales')).toEqual(lines)
})

test('xoá một vạch rồi lưu: vạch kia và chỗ các bàn giữ nguyên', async ({ page }) => {
  await openFloor(page)
  const places = await readPlaces(page, 'sales')
  await openArrange(page)
  await pickTool(page, 'Kẻ vạch')
  await page.getByRole('button', { name: /^Xoá vạch dọc giữa cột 2 và 3/ }).click()
  await expect.poll(() => readLines(page, 'arrange')).toEqual([lineKey(HORIZONTAL)])
  await saveArrange(page)
  expect(await readLines(page, 'sales')).toEqual([lineKey(HORIZONTAL)])
  expect(await readPlaces(page, 'sales')).toEqual(places)
  expect((await floorNow()).lines.map(lineKey)).toEqual([lineKey(HORIZONTAL)])
})

test('lọc một khu: về lưới xếp liền theo tên bàn; bỏ lọc thì lại đúng chỗ', async ({ page }) => {
  await openFloor(page)
  await expect(canvas(page, 'sales')).toBeVisible()
  await areaSelect(page).selectOption({ label: `${E2E_AREA_NAME} (${E2E_TABLE_COUNT})` })
  await expect(tiles(page)).toHaveCount(E2E_TABLE_COUNT)
  await expect(page.locator('[data-floor-canvas], [data-lane], [data-line]')).toHaveCount(0)
  expect(await tiles(page).evaluateAll((els) => els.map((el) => el.getAttribute('data-table-id')))).toEqual(readRunState().tableIds)
  await areaSelect(page).selectOption({ index: 0 })
  await expect(canvas(page, 'sales')).toBeVisible()
})

test('màn 768px: vẫn giữ chỗ bàn, trang không cuộn ngang ở cả màn bán hàng lẫn màn Xếp bàn', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await openFloor(page)
  await expect(canvas(page, 'sales')).toBeVisible()
  expect(await sidewaysScroll(page)).toBe(0)
  await openArrange(page)
  expect(await sidewaysScroll(page)).toBe(0)
  await cancelArrange(page)
})

test('thu ngân xem được sơ đồ nhưng không có nút Xếp bàn', async ({ browser, consoleErrors }, info) => {
  const baseURL = info.project.use.baseURL!
  const context = await browser.newContext({
    baseURL, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh', viewport: { width: 1920, height: 1080 },
    storageState: { cookies: sessionCookies(await cashierSession(), baseURL), origins: [] },
  })
  try {
    const page = await context.newPage()
    watchConsole(page, consoleErrors)
    await openFloor(page)
    await expect(canvas(page, 'sales')).toBeVisible()
    await expect(arrangeButton(page)).toHaveCount(0)
  } finally {
    await context.close()
  }
})
