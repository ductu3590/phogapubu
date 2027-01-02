// Ô bấm thao tác bàn, cột phải xem lại, và vai của ô bàn trên Sơ đồ.
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { OpenTableSession } from '@/lib/actions/table-session'
import { tableActionView, type TableAction } from '@/lib/table-action'
import TableActionPanel from './table-action-panel'
import { ReservationTableActions, SessionTableActions } from './table-actions'

const session = (id: string, names: string[], over: Partial<OpenTableSession> = {}) => ({
  session_id: id, table_number: names.join(', '), tables: names.map((n) => ({ id: n, table_number: n })), status: 'open', total: 100000, ...over,
}) as OpenTableSession
const free = { move: null, add: null, join: null }

describe('ô bấm thao tác bàn đang có khách', () => {
  const html = (s: OpenTableSession, blocked: Parameters<typeof SessionTableActions>[0]['blocked'] = free) => renderToStaticMarkup(
    <SessionTableActions session={s} blocked={blocked} busy={false} onStart={vi.fn()} onReleaseHost={vi.fn()} onReset={vi.fn()} />)

  it('ba ô có tên và kết quả, không còn danh sách xổ', () => {
    const out = html(session('s1', ['S31']))
    for (const text of ['Chuyển bàn', 'Sang bàn trống', 'Thêm bàn', 'Ngồi rộng thêm', 'Nhập bàn', 'Chung hoá đơn', 'Nhả quyền gọi món', 'Bỏ bàn: đóng bàn, không thu tiền']) expect(out).toContain(text)
    expect(out).not.toContain('<select')
  })
  it('ô không dùng được thì khoá và nói lý do', () => {
    const out = html(session('s1', ['S31']), { move: 'Hết bàn trống', add: 'Hết bàn trống', join: null })
    expect(out.match(/disabled=""/g)).toHaveLength(2)
    expect(out).toContain('Hết bàn trống')
    expect(out).not.toContain('Sang bàn trống')
  })
  it('phiên hết hạn còn nợ: không còn bàn để chuyển, vẫn bỏ bàn được', () => {
    const out = html(session('s1', ['S31'], { status: 'closed' }))
    expect(out).not.toContain('Chuyển bàn')
    expect(out).toContain('Bỏ bàn')
  })
  it('khách đặt: chuyển sang bàn trống hoặc đổi với khách khác', () => {
    const out = renderToStaticMarkup(<ReservationTableActions blocked={{ resMove: null, resSwap: 'Chưa có khách đổi được' }} busy={false} onStart={vi.fn()} />)
    expect(out).toContain('Đổi với khách khác')
    expect(out).toContain('Chưa có khách đổi được')
  })
})

describe('cột phải khi đang thao tác', () => {
  const data = { sessions: [session('s1', ['S31', 'S32'])], reservations: [], tables: ['S31', 'S32', 'H11'].map((n) => ({ id: n, table_number: n, area_id: null })), now: Date.UTC(2027, 0, 2, 10) }
  const html = (action: TableAction, over: { busy?: boolean; error?: string } = {}) => renderToStaticMarkup(
    <TableActionPanel action={action} view={tableActionView(action, data)} busy={over.busy ?? false} error={over.error ?? null} onChange={vi.fn()} onConfirm={vi.fn()} onCancel={vi.fn()} />)
  const action: TableAction = { kind: 'move', sourceId: 's1', fromTableId: null, target: null }

  it('chưa chọn bàn: nhắc bấm trên sơ đồ, chưa có nút xác nhận', () => {
    const out = html(action)
    expect(out).toContain('bấm một bàn trống có viền cam')
    expect(out).toContain('Chỉ S31')
    expect(out).not.toContain('Chuyển cả mâm sang')
  })
  it('đã chọn: nút ghi rõ việc sẽ làm', () => {
    expect(html({ ...action, target: 'H11' })).toContain('Chuyển cả mâm sang H11')
  })
  it('bàn đích vừa mất: báo; nhưng đang gửi thì không báo nhầm', () => {
    expect(html({ ...action, target: 'X' })).toContain('không còn dùng được')
    expect(html({ ...action, target: 'X' }, { busy: true })).not.toContain('không còn dùng được')
  })
  it('lỗi của server hiện ngay trong cột', () => {
    expect(html({ ...action, target: 'H11' }, { error: 'Bàn đang có khách' })).toContain('Bàn đang có khách')
  })
  it('bàn nguồn đã đóng: chỉ còn nút Đóng', () => {
    const out = html({ ...action, sourceId: 'khong-con' })
    expect(out).toContain('vừa được đóng hoặc đổi ở máy khác')
    expect(out).not.toContain('Huỷ, quay lại')
  })
})
