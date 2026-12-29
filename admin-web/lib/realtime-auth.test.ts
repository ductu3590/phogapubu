import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openAuthedChannel } from './realtime-auth'
import { watchRealtime } from './realtime-watch'

// Chạy supabase-js THẬT, chỉ thay ổ cắm mạng: lỗi nằm ở thứ tự "gửi yêu cầu vào kênh" và "đọc xong phiên đăng nhập".
const phan = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
const TOKEN = `${phan({ alg: 'HS256', typ: 'JWT' })}.${phan({ sub: 'u1', role: 'authenticated', exp: 4_000_000_000 })}.chu-ky`

class OCamGia {
  static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3
  static daGui: { event: string; topic: string; payload: { access_token?: string } }[] = []
  readyState = 0
  binaryType = ''
  onopen: (() => void) | null = null
  onclose: ((e: object) => void) | null = null
  onerror: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  constructor() { setTimeout(() => { this.readyState = 1; this.onopen?.() }, 0) }
  send(data: string) {
    const m = JSON.parse(data)
    // Bản 2 của giao thức gửi mảng [join_ref, ref, topic, event, payload].
    OCamGia.daGui.push(Array.isArray(m) ? { topic: m[2], event: m[3], payload: m[4] } : m)
  }
  close() { this.readyState = 3; this.onclose?.({ code: 1000 }) }
}

function mayKhach(docPhienMs: number) {
  const phien = JSON.stringify({
    access_token: TOKEN, refresh_token: 'r', token_type: 'bearer', expires_in: 1e8, expires_at: 4_000_000_000,
    user: { id: 'u1', aud: 'authenticated', role: 'authenticated' },
  })
  return createClient('http://may-thu.test', 'khoa-khach', {
    auth: {
      autoRefreshToken: false,
      storage: {
        getItem: async (k: string) => {
          await new Promise((r) => setTimeout(r, docPhienMs))
          return k.includes('code-verifier') ? null : phien
        },
        setItem: async () => {}, removeItem: async () => {},
      },
    },
    realtime: { transport: OCamGia as never },
  })
}

const vaoKenh = () => OCamGia.daGui.filter((m) => m.event === 'phx_join')

afterEach(() => { OCamGia.daGui = [] })

describe('mở kênh nghe sau khi gắn phiên đăng nhập', () => {
  it.each([0, 60])('lõi chung vào kênh bằng phiên của người dùng, kể cả khi đọc phiên mất %d ms', async (cham) => {
    const client = mayKhach(cham)
    const watcher = watchRealtime({
      client: client as never, channel: 'pos', sources: [{ table: 'orders', filter: 'store_id=eq.s1' }],
      load: () => {}, onConnected: () => {}, debounceMs: 0, intervalMs: 60_000, loadOnStart: false,
    })
    await vi.waitFor(() => expect(vaoKenh()).toHaveLength(1), { timeout: 2_000 })
    expect(vaoKenh()[0].payload.access_token).toBe(TOKEN)
    watcher.dispose()
  })

  it('rời màn trước khi đọc xong phiên thì không để lại kênh nào', async () => {
    const client = mayKhach(40)
    const dung = vi.fn(() => client.channel('k').subscribe())
    openAuthedChannel(client as never, dung)()
    await new Promise((r) => setTimeout(r, 200))
    expect(dung).not.toHaveBeenCalled()
    expect(client.getChannels()).toHaveLength(0)
  })

  it('đọc phiên hỏng vẫn mở kênh, không im lặng bỏ luôn', async () => {
    const client = mayKhach(0)
    vi.spyOn(client.realtime, 'setAuth').mockRejectedValueOnce(new Error('mất mạng'))
    const dong = openAuthedChannel(client as never, () => client.channel('k').subscribe())
    await vi.waitFor(() => expect(vaoKenh()).toHaveLength(1), { timeout: 2_000 })
    dong()
  })

  const goc = join(__dirname, '..')
  const quet = (thuMuc: string): string[] => readdirSync(thuMuc, { withFileTypes: true }).flatMap((f) => {
    const p = join(thuMuc, f.name)
    if (f.isDirectory()) return quet(p)
    return /\.tsx?$/.test(f.name) && !/\.test\.tsx?$/.test(f.name) ? [p] : []
  })
  const tepCo = (dung: (s: string) => boolean) => ['app', 'lib', 'components'].flatMap((d) => quet(join(goc, d)))
    .filter((p) => dung(readFileSync(p, 'utf8')))
    .map((p) => relative(goc, p).replaceAll('\\', '/'))

  it('không màn nào tự mở kênh trần', () => {
    const viPham = tepCo((s) => /\.channel\(/.test(s) && !s.includes('openAuthedChannel('))
    // Màn bếp dùng token riêng, supabase-js gắn ngay lúc tạo client (lib/supabase/kitchen-client.ts).
    expect(viPham).toEqual(['app/kitchen/[storeSlug]/kitchen-display.tsx'])
  })

  // postgres_changes bắt máy chủ kiểm quyền cho TỪNG màn ở TỪNG dòng đổi. POS và nhân viên nghe qua lib/store-changes.ts;
  // chỉ màn bếp còn đường cũ (Đợt 2).
  it('chỉ màn bếp còn nghe thẳng bảng', () => {
    expect(tepCo((s) => s.includes("'postgres_changes'"))).toEqual(['app/kitchen/[storeSlug]/kitchen-display.tsx', 'lib/realtime-watch.ts'])
    expect(tepCo((s) => s.includes('watchServiceRequests({') || s.includes('watchRealtime({')).filter((p) => !p.startsWith('app/kitchen/')))
      .toEqual(['lib/realtime-watch.ts', 'lib/service-request-queue.ts'])
  })
})
