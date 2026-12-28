import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FloorSnapshot } from '@/lib/area-layout'

const mocks = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn() }))
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/lib/pos-browser-reads', () => ({ readFloorLayout: mocks.read }))
vi.mock('@/lib/actions/floor-layout', () => ({ saveFloorCanvas: mocks.save }))

const { useFloorLayout } = await import('./use-floor-layout')

const snapshot: FloorSnapshot = { version: 3, mode: 'areas', lines: [], areas: [], tables: [{ id: 't1', table_number: 'S11', area_id: null, pos_x: 0, pos_y: 0 }] }

/** Vẽ tĩnh một lần để lấy các hàm của hook; ref sống tiếp nên begin rồi save chạy được, state thì không đổi. */
function hook() {
  let floor!: ReturnType<typeof useFloorLayout>
  function Probe() { floor = useFloorLayout('store-1', snapshot, null); return null }
  renderToStaticMarkup(<Probe />)
  return floor
}

describe('useFloorLayout báo kết quả cho màn gọi', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.read.mockResolvedValue({ ok: true, snapshot })
    mocks.save.mockResolvedValue({ ok: true, snapshot })
  })

  it('begin: mở được, đọc hỏng, đọc ném đều trả kết quả', async () => {
    await expect(hook().begin()).resolves.toMatchObject({ ok: true })
    mocks.read.mockResolvedValue({ ok: false, error: 'Không tải được sơ đồ: hết phiên' })
    await expect(hook().begin()).resolves.toEqual({ ok: false, error: 'Không tải được sơ đồ: hết phiên' })
    mocks.read.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(hook().begin()).resolves.toEqual({ ok: false, error: 'Không mở được màn Xếp bàn. Kiểm tra mạng rồi thử lại.' })
  })
  it('save: lời gọi rơi giữa đường là CHƯA XÁC NHẬN, chỉ console.warn, và bấm lưu lại được', async () => {
    const floor = hook()
    await floor.begin()
    mocks.save.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const lost = await floor.save()
    expect(lost).toMatchObject({ ok: false })
    const message = lost && !lost.ok ? lost.error : ''
    expect(message).toContain('Chưa xác nhận')
    expect(message).toContain('Lưu sơ đồ')
    expect(message).toContain('Hủy chỉnh sửa')
    expect(warn).toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
    await expect(floor.save()).resolves.toMatchObject({ ok: true })
    expect(mocks.save).toHaveBeenCalledTimes(2)
  })
  it('save: máy chủ từ chối thì trả nguyên văn; chưa mở màn xếp thì không gọi máy chủ', async () => {
    const floor = hook()
    await expect(floor.save()).resolves.toBeNull()
    expect(mocks.save).not.toHaveBeenCalled()
    await floor.begin()
    mocks.save.mockResolvedValue({ ok: false, error: 'Vạch kẻ không hợp lệ' })
    await expect(floor.save()).resolves.toEqual({ ok: false, error: 'Vạch kẻ không hợp lệ' })
  })
  it('refresh: đọc ném không thành lỗi rơi', async () => {
    mocks.read.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(hook().refresh()).resolves.toBeUndefined()
  })
})
