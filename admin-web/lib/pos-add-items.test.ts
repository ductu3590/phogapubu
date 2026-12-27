import { describe, expect, it, vi } from 'vitest'
import { createCartRequest } from './order-draft'
import { addItemsRpcFailure, cartLocked, SEND_IDLE, sendAddItems, sendFailed, sendStarted, UNSURE_MESSAGE } from './pos-add-items'

const refused = { ok: false as const, error: 'Phiên bàn không còn mở' }
const lost = { ok: false as const, error: 'fetch failed', uncertain: true }

describe('addItemsRpcFailure — lỗi RPC có cho biết món đã lưu hay chưa', () => {
  it('RPC tự từ chối (RAISE): chắc chắn chưa lưu', () => {
    expect(addItemsRpcFailure({ message: 'Phiên bàn không còn mở', code: 'P0001' })).toEqual(refused)
  })
  it.each([[''], [undefined], [null], ['504']])('không có mã Postgres / PostgREST (%s): chưa rõ', (code) => {
    expect(addItemsRpcFailure({ message: 'fetch failed', code })).toEqual(lost)
  })
  it('PGRST001 = mất kết nối DB giữa chừng: chưa rõ', () => {
    expect(addItemsRpcFailure({ message: 'client error', code: 'PGRST001' })).toMatchObject({ uncertain: true })
  })
  it.each(['57014', 'PGRST301', 'PGRST003'])('lỗi hạ tầng có mã (%s): lần này chưa lưu, không nói gì về lần trước', (code) => {
    expect(addItemsRpcFailure({ message: 'x', code })).toEqual({ ok: false, error: 'x', thisTryOnly: true })
  })
})

describe('sendAddItems', () => {
  it('lệnh gọi ném lỗi (mất mạng): chưa rõ, có ghi log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(sendAddItems(async () => { throw new Error('net') })).resolves.toMatchObject({ ok: false, uncertain: true })
    expect(log).toHaveBeenCalledTimes(1)
    log.mockRestore()
  })
  it('kết quả bình thường: trả nguyên', async () => {
    await expect(sendAddItems(async () => ({ ok: true }))).resolves.toEqual({ ok: true })
    await expect(sendAddItems(async () => refused)).resolves.toEqual(refused)
  })
})

describe('trạng thái gửi của hộp thêm món', () => {
  it('đang gửi: khoá giỏ; bị từ chối chắc chắn: hiện câu của server, mở giỏ', () => {
    expect(cartLocked(SEND_IDLE)).toBe(false)
    const sending = sendStarted(SEND_IDLE)
    expect(cartLocked(sending)).toBe(true)
    const after = sendFailed(sending, refused)
    expect(after).toEqual({ sending: false, unsure: false, error: 'Phiên bàn không còn mở' })
    expect(cartLocked(after)).toBe(false)
  })

  it('chưa rõ: giỏ vẫn khoá, cả lúc gửi lại; câu trả lời chắc chắn mới mở', () => {
    const unsure = sendFailed(sendStarted(SEND_IDLE), lost)
    expect(unsure).toEqual({ sending: false, unsure: true, error: 'Chưa rõ món đã lưu hay chưa. Bấm lại để kiểm tra, không tạo trùng.' })
    expect(cartLocked(unsure)).toBe(true)
    const again = sendStarted(unsure)
    expect(again).toEqual({ sending: true, unsure: true, error: null })
    expect(sendFailed(again, lost)).toEqual(unsure)
    expect(cartLocked(sendFailed(again, refused))).toBe(false)
  })

  it('gửi lại mà bị chặn trước khi hỏi DB: vẫn chưa rõ lần trước, giỏ vẫn khoá, có kèm lý do', () => {
    const blocked = { ok: false as const, error: 'Không có quyền', thisTryOnly: true }
    const again = sendFailed(sendStarted(sendFailed(sendStarted(SEND_IDLE), lost)), blocked)
    expect(cartLocked(again)).toBe(true)
    expect(again.error).toContain(UNSURE_MESSAGE)
    expect(again.error).toContain('Không có quyền')
    // Lần gửi ĐẦU bị chặn như vậy thì chắc chắn chưa lưu gì.
    expect(sendFailed(sendStarted(SEND_IDLE), blocked)).toEqual({ sending: false, unsure: false, error: 'Không có quyền' })
  })

  it('mã thao tác giữ nguyên suốt lúc chưa rõ, chỉ đổi khi giỏ đã mở và được sửa', () => {
    let n = 0
    const cart = createCartRequest(() => `id-${++n}`)
    let state = SEND_IDLE
    const edit = () => { if (!cartLocked(state)) cart.changed() }
    const sent: string[] = []
    const send = (r: typeof lost | typeof refused) => {
      state = sendStarted(state); sent.push(cart.id()); edit(); state = sendFailed(state, r); edit()
    }
    send(lost)
    send(lost)
    send(refused)
    expect(sent).toEqual(['id-1', 'id-1', 'id-1'])
    expect(cart.id()).toBe('id-2')
  })
})
