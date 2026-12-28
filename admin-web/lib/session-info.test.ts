import { afterEach, describe, expect, it, vi } from 'vitest'
import { CUSTOMER_NAME_MAX, saveSessionInfo, SESSION_NOTE_MAX, sessionInfoPatch, sessionInfoSnapshot, sessionNote } from './session-info'

describe('sessionInfoPatch', () => {
  it('chỉ khác khoảng trắng thì coi như không đổi', () => {
    expect(sessionInfoPatch({ name: 'Anh Long', note: '' }, { name: 'Anh Long ', note: '' })).toBeNull()
  })

  it('chỉ gửi ô đã sửa', () => {
    expect(sessionInfoPatch({ name: 'Anh Long', note: '' }, { name: 'Anh Long', note: 'gần cửa' })).toEqual({ note: 'gần cửa' })
  })

  it('xoá trống gửi chuỗi rỗng', () => {
    expect(sessionInfoPatch({ name: 'Anh Long', note: 'x' }, { name: '', note: 'x' })).toEqual({ customerName: '' })
  })

  it('sửa cả hai, giá trị gửi đã cắt khoảng trắng', () => {
    expect(sessionInfoPatch({ name: '', note: '' }, { name: ' Chị Hà ', note: ' ít cay\n' }))
      .toEqual({ customerName: 'Chị Hà', note: 'ít cay' })
  })
})

describe('sessionNote', () => {
  it('thiếu / rỗng / toàn khoảng trắng là không có ghi chú', () => {
    expect(sessionNote(undefined)).toBeNull()
    expect(sessionNote({})).toBeNull()
    expect(sessionNote({ note: null })).toBeNull()
    expect(sessionNote({ note: '  ' })).toBeNull()
  })

  it('có chữ thì trả chữ đã cắt khoảng trắng', () => {
    expect(sessionNote({ note: ' gần cửa ' })).toBe('gần cửa')
  })
})

describe('sessionInfoSnapshot', () => {
  it('chốt mã phiên cùng tên và ghi chú đang hiện', () => {
    expect(sessionInfoSnapshot({ session_id: 's1', guest_name: ' Anh Long ', note: ' gần cửa ' }))
      .toEqual({ sessionId: 's1', name: 'Anh Long', note: 'gần cửa' })
    expect(sessionInfoSnapshot({ session_id: 's2' })).toEqual({ sessionId: 's2', name: '', note: '' })
  })
})

it('giới hạn độ dài khớp mig 159', () => {
  expect([CUSTOMER_NAME_MAX, SESSION_NOTE_MAX]).toEqual([60, 200])
})

describe('saveSessionInfo', () => {
  const before = { name: 'Anh Long', note: '' }
  afterEach(() => vi.restoreAllMocks())

  it('không đổi gì thì không gọi server, coi như xong', async () => {
    const send = vi.fn()
    await expect(saveSessionInfo('s1', before, { name: 'Anh Long ', note: '' }, send)).resolves.toEqual({ ok: true })
    expect(send).not.toHaveBeenCalled()
  })

  it('gửi đúng phiên và đúng ô đã sửa, trả lỗi của server nguyên văn', async () => {
    const send = vi.fn(async () => ({ ok: false as const, error: 'Bàn đã đóng, không sửa được nữa' }))
    await expect(saveSessionInfo('s1', before, { name: 'Anh Long', note: 'gần cửa' }, send))
      .resolves.toEqual({ ok: false, error: 'Bàn đã đóng, không sửa được nữa' })
    expect(send).toHaveBeenCalledWith('s1', { note: 'gần cửa' })
  })

  it('báo đang lưu: true trước khi gửi, false sau khi có kết quả (cả khi ném)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const fail of [false, true]) {
      const log: unknown[] = []
      await saveSessionInfo('s1', before, { name: '', note: '' }, async () => {
        log.push('send')
        if (fail) throw new TypeError('Failed to fetch')
        return { ok: true }
      }, (saving) => log.push(saving))
      expect(log).toEqual([true, 'send', false])
    }
  })

  it('không đổi gì thì không báo đang lưu', async () => {
    const onSaving = vi.fn()
    await saveSessionInfo('s1', before, before, vi.fn(), onSaving)
    expect(onSaving).not.toHaveBeenCalled()
  })

  it('mất mạng (action ném) thì trả câu báo mạng, chỉ console.warn', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error')
    const send = vi.fn(async () => { throw new TypeError('Failed to fetch') })
    await expect(saveSessionInfo('s1', before, { name: '', note: '' }, send))
      .resolves.toEqual({ ok: false, error: 'Chưa lưu được, kiểm tra lại mạng!' })
    expect(warn).toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  })
})
