import { defineConfig, devices } from '@playwright/test'

// Bộ kiểm chạy tại chỗ (so ảnh hoá đơn): KHÔNG global-setup, KHÔNG web server, KHÔNG chạm DB, không cần .env.
// Chạy: npx playwright test -c playwright.local.config.ts

// Hoá đơn ghi giờ theo múi giờ của tiến trình vẽ HTML → chốt giờ VN để máy nào chạy cũng ra cùng chữ.
process.env.TZ = 'Asia/Ho_Chi_Minh'

export default defineConfig({
  testDir: './e2e-local',
  testMatch: '**/*.spec.ts',
  outputDir: './test-results/local',
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    // Khổ giấy 80mm ở 96dpi. Tỉ lệ 2 để lệch nửa điểm cũng lộ.
    viewport: { width: 302, height: 900 },
    deviceScaleFactor: 2,
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
  },
})
