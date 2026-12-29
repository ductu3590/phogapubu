import path from 'node:path'

type BillCases = typeof import('./bill-cases')

// Vẽ hoá đơn bằng chính component đang chạy, qua Vite ở chế độ nhúng: không mở cổng, không cần Next.
let vite: Awaited<ReturnType<typeof import('vitest/node')['createViteServer']>> | undefined

export async function openRenderer() {
  const { createViteServer } = await import('vitest/node')
  const root = path.join(__dirname, '..')
  vite = await createViteServer({
    root,
    configFile: path.join(root, 'vitest.config.ts'),
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  })
  const cases = (await vite.ssrLoadModule('/e2e-local/bill-cases.tsx')) as BillCases
  // CSS nền thật của app (Tailwind preflight + globals.css), qua đúng postcss.config.mjs.
  const css = (await vite.ssrLoadModule('/app/globals.css?inline')).default as string
  return { ...cases, page: (bill: string) => wrap(css, bill) }
}

export async function closeRenderer() {
  await vite?.close()
  vite = undefined
}

// MỘT khung cho cả bản gốc lẫn bản mới (class của html/body chép từ app/layout.tsx) → ảnh chỉ khác nhau do mã vẽ bill.
const wrap = (css: string, bill: string) =>
  `<!DOCTYPE html><html lang="vi" class="h-full antialiased"><head><meta charset="utf-8"><style>${css}</style></head>` +
  `<body class="min-h-full flex flex-col overflow-x-hidden">${bill}</body></html>`
