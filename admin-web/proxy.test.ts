import fs from 'node:fs'
import path from 'node:path'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Proxy đứng trước MỌI request. Next 16 xoá header `rsc` trước khi gọi proxy (next/dist/server/web/adapter.js), nên test
// ở đây KHÔNG gửi `rsc` cho lượt chuyển trang — đúng như proxy nhìn thấy trên production.
const mocks = vi.hoisted(() => {
  const user = { value: null as null | { id: string; app_metadata?: Record<string, unknown> } }
  const op = { value: null as null | { role: string; store_id: string | null; is_active: boolean } }
  const getUser = vi.fn(async () => ({ data: { user: user.value } }))
  const getSession = vi.fn(async () => ({ data: { session: null } }))
  const from = vi.fn(() => {
    const b: Record<string, unknown> = {}
    b.select = () => b
    b.eq = () => b
    b.maybeSingle = async () => ({ data: op.value })
    return b
  })
  return { user, op, getUser, getSession, from }
})
vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({ auth: { getUser: mocks.getUser, getSession: mocks.getSession }, from: mocks.from }),
}))

const { proxy } = await import('./proxy')

const call = (url: string, headers: Record<string, string> = {}, method = 'GET') =>
  proxy(new NextRequest(new URL(url, 'https://mevo.vn'), { method, headers }))
const SOFT = { 'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'cors' }
const HARD = { 'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate' }
const movedTo = (res: Response) => { const to = res.headers.get('location'); return to ? new URL(to).pathname : null }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.user.value = { id: 'u1' }
  mocks.op.value = { role: 'store_owner', store_id: 's1', is_active: true }
})

describe('proxy — lượt chuyển trang trong ứng dụng đi thẳng', () => {
  it.each(['/admin/settings', '/admin/inventory', '/admin/bills?date=2026-12-28', '/staff/order'])('%s: chỉ làm mới phiên, không hỏi người dùng / quyền', async (url) => {
    const res = await call(url, SOFT)
    expect(movedTo(res)).toBeNull()
    expect(mocks.getSession).toHaveBeenCalledTimes(1)
    expect(mocks.getUser).not.toHaveBeenCalled()
    expect(mocks.from).not.toHaveBeenCalled()
  })
  it('server action vẫn đi thẳng như cũ', async () => {
    await call('/admin/pos', { 'next-action': 'abc', ...SOFT }, 'POST')
    expect(mocks.getUser).not.toHaveBeenCalled()
  })
})

describe('proxy — còn lại vẫn kiểm đầy đủ', () => {
  it('tải cứng /admin: có hỏi người dùng và quyền', async () => {
    expect(movedTo(await call('/admin/settings', HARD))).toBeNull()
    expect(mocks.getUser).toHaveBeenCalledTimes(1)
    expect(mocks.from).toHaveBeenCalledTimes(1)
  })
  it('chưa đăng nhập → /login; thiếu sec-fetch-dest (trình duyệt cũ) cũng kiểm như tải cứng', async () => {
    mocks.user.value = null
    expect(movedTo(await call('/admin/settings', HARD))).toBe('/login')
    expect(movedTo(await call('/admin/settings'))).toBe('/login')
  })
  it('thu ngân mở thẳng Cài đặt → về POS', async () => {
    mocks.op.value = { role: 'store_cashier', store_id: 's1', is_active: true }
    expect(movedTo(await call('/admin/settings', HARD))).toBe('/admin/pos')
  })
  it('còn cờ đổi mật khẩu → trang đổi mật khẩu', async () => {
    mocks.user.value = { id: 'u1', app_metadata: { must_change_password: true } }
    expect(movedTo(await call('/admin/pos', HARD))).toBe('/change-password')
  })
  // /mevo chỉ chặn ở layout (trang con không tự chặn), /print + /login không phải menu quản trị → không đi đường tắt.
  it.each(['/mevo/stores', '/print/bill', '/login', '/adminx', '/staffing'])('%s: chuyển trang vẫn kiểm đầy đủ', async (url) => {
    await call(url, SOFT)
    expect(mocks.getUser).toHaveBeenCalledTimes(1)
  })
  it('iframe / POST thường không được coi là chuyển trang', async () => {
    await call('/admin/settings', { 'sec-fetch-dest': 'iframe' })
    await call('/admin/settings', SOFT, 'POST')
    expect(mocks.getUser).toHaveBeenCalledTimes(2)
  })
})

// Proxy không còn chặn vai cho lượt chuyển trang, layout thì không dựng lại khi đổi trang con → mỗi trang PHẢI tự chặn.
describe('mọi trang /admin, /staff tự chặn vai', () => {
  const root = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
  const pages = ['app/admin', 'app/staff'].flatMap((dir) =>
    (fs.readdirSync(path.join(root, dir), { recursive: true }) as string[])
      .filter((f) => /(^|[\\/])page\.tsx$/.test(f) && !f.includes('@modal'))
      .map((f) => path.join(root, dir, f)))
  const guard = /require(AdminPage|StaffArea)OrRedirect\(/
  it('tìm thấy trang', () => expect(pages.length).toBeGreaterThan(15))
  it.each(pages.map((p) => [path.relative(root, p).replaceAll('\\', '/'), p]))('%s', (_name, file) => {
    const src = fs.readFileSync(file, 'utf8')
    // Trang chỉ chuyển hướng (vd. /staff → /staff/order): không có dữ liệu để lộ.
    if (/redirect\('[^']+'\)/.test(src) && !/createClient|createAdminClient|<[A-Z]/.test(src)) return
    const screen = src.match(/from '\.\/([a-z-]+-screen)'/)?.[1]
    const code = src + (screen ? fs.readFileSync(path.join(path.dirname(file), `${screen}.tsx`), 'utf8') : '')
    expect(code).toMatch(guard)
  })
})
