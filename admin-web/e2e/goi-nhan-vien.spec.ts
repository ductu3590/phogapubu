// Thanh "Gọi nhân viên" trên điện thoại nhân viên (lib/staff-call-watcher.ts). Chạy trên Bảo Lương.
// Gọi từ bàn E2E, không mở phiên. Yêu cầu gọi được ghi id và xoá ở teardown.
import { test, expect, type Page } from '@playwright/test'
import { callStaffFrom, e2eTableName, readRunState } from './seed'

test.use({ viewport: { width: 390, height: 844 } })

const card = (page: Page, i: number) => page.getByRole('button', { name: `${e2eTableName(i)} gọi nhân viên`, exact: false })

/** Khách bấm gọi → thẻ bàn hiện sau bao nhiêu ms. */
async function callAndWait(page: Page, i: number) {
  await expect(card(page, i)).toHaveCount(0)
  await callStaffFrom(readRunState().tableIds[i - 1])
  const from = Date.now()
  await expect(card(page, i)).toBeVisible({ timeout: 8_000 })
  return Date.now() - from
}

for (const [i, path] of [[1, '/staff/order'], [2, '/staff/orders'], [3, '/staff/tables']] as const) {
  test(`khách gọi: thẻ bàn hiện ở ${path}, chạm vào thì mất`, async ({ page }) => {
    await page.goto(path)
    await page.waitForTimeout(4_000) // chờ nối tín hiệu trực tiếp
    console.log(`[e2e] ${path}: thẻ hiện sau ${await callAndWait(page, i)}ms`)
    await card(page, i).click()
    await expect(card(page, i)).toHaveCount(0)
    await page.reload()
    await expect(page.getByText('MEVO · Đặt hộ')).toBeVisible()
    await expect(card(page, i)).toHaveCount(0)
  })
}

test('mất tín hiệu trực tiếp: vẫn hiện nhờ hỏi dự phòng, và không hỏi qua server action', async ({ page }) => {
  await page.routeWebSocket(/realtime/, () => { /* nuốt kết nối: trang tưởng đang nối, không có tín hiệu nào tới */ })
  let reads = 0
  let actions = 0
  page.on('request', (r) => {
    if (r.url().includes('/rpc/list_open_service_requests')) reads++
    if (r.method() === 'POST' && r.headers()['next-action']) actions++
  })
  await page.goto('/staff/orders')
  await page.waitForTimeout(12_000)
  const [idleReads, idleActions] = [reads, actions]
  console.log(`[e2e] 12 giây không ai gọi: ${idleReads} lượt đọc, ${idleActions} server action`)
  expect(idleReads).toBeGreaterThanOrEqual(1)
  expect(idleReads).toBeLessThanOrEqual(5)
  console.log(`[e2e] mất tín hiệu: thẻ hiện sau ${await callAndWait(page, 4)}ms`)
})
