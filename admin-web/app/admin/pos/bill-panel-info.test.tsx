import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { OpenTableSession } from '@/lib/actions/table-session'
import PosBillPanel from './bill-panel'
import SessionInfoDialog from './session-info-dialog'

vi.mock('@/lib/actions/table-session', () => ({}))

const BUTTON = 'aria-label="Sửa tên khách và ghi chú"'

const session = (patch: Partial<OpenTableSession> = {}): OpenTableSession => ({
  session_id: 's1', table_id: 't1', table_number: 'Bàn 1', tables: [{ id: 't1', table_number: 'Bàn 1' }],
  is_open_ordering: false, status: 'open', close_reason: null, opened_at: '2026-12-28T11:00:00Z',
  opened_by: 'staff', last_activity_at: '2026-12-28T11:00:00Z', has_host: false, needs_review: false,
  order_count: 0, total: 0, unpaid_total: 0, cooking_count: 0, idle_timeout_minutes: 420, orders: [],
  ...patch,
})
const second = session({ session_id: 's2', table_id: 't2', table_number: 'Bàn 2', tables: [{ id: 't2', table_number: 'Bàn 2' }] })

const render = (selected: OpenTableSession | null, picked: OpenTableSession[] = []) =>
  renderToStaticMarkup(
    <PosBillPanel now={Date.now()} loadDebtCustomers={async () => ({ ok: true, customers: [] })} selected={selected} picked={picked} freeTables={[]} moveTargets={[]} moveAreas={[]}
      onMoveTable={vi.fn()} onMoveTray={vi.fn()} otherSessions={[]} trayColors={new Map()} busy={false}
      onPay={vi.fn()} onPrint={vi.fn()} onReset={vi.fn()} onAddTable={vi.fn()} onMergeInto={vi.fn()} onReleaseHost={vi.fn()}
      onConfirmOrder={vi.fn()} onRejectOrder={vi.fn()} onPrintOrder={vi.fn()} onOpenManualOrder={vi.fn()} onVoidOrderItem={vi.fn()}
      onSetItemQuantity={vi.fn()} onRestoreOrderItem={vi.fn()} onSetDiscount={vi.fn()} onClearPick={vi.fn()} onEditInfo={vi.fn()}
      onDismiss={vi.fn()} preorders={[]} onPrintPreorder={async () => ({ ok: true })} />,
  )

describe('đầu hoá đơn: tên khách và ghi chú', () => {
  it('một mâm đang mở có nút sửa', () => {
    expect(render(session())).toContain(BUTTON)
  })
  it('bill gộp nhiều mâm và phiên hết hạn không có nút', () => {
    expect(render(null, [session(), second])).not.toContain(BUTTON)
    expect(render(session({ status: 'closed', close_reason: 'timeout', needs_review: true }))).not.toContain(BUTTON)
  })
  it('ghi chú hiện đủ chữ, được xuống dòng, không cắt', () => {
    const note = 'Dị ứng lạc, mang thêm bát nhỏ cho trẻ con. '.repeat(4).trim()
    const line = render(session({ note })).match(/<p data-session-note="[^"]*" class="([^"]*)">([^<]*)<\/p>/)
    expect(line?.[2]).toBe(note)
    expect(line?.[1]).toContain('break-words')
    expect(line?.[1]).not.toContain('truncate')
  })
  it('không có ghi chú (null, thiếu trường, toàn khoảng trắng) thì không có dòng trống', () => {
    for (const html of [render(session()), render(session({ note: null })), render(session({ note: '  ' }))]) {
      expect(html).not.toContain('data-session-note')
    }
  })
  it('bill gộp ghi tên khách sau từng mâm, không kèm số khách', () => {
    const html = render(null, [session({ guest_name: 'Anh Long', party_size: 6 }), second])
    expect(html).toContain('Bàn 1 (Anh Long) + Bàn 2')
    expect(html).not.toContain('6 khách')
  })
})

describe('hộp sửa ở POS', () => {
  it('tiêu đề kèm tên bàn, điền sẵn tên và ghi chú', () => {
    const html = renderToStaticMarkup(
      <SessionInfoDialog session={session({ guest_name: 'Anh Long', note: 'Bàn sinh nhật' })} onClose={vi.fn()} onSaved={vi.fn()} />,
    )
    expect(html).toContain('Tên khách và ghi chú · Bàn 1')
    expect(html).toContain('value="Anh Long"')
    expect(html).toContain('Bàn sinh nhật</textarea>')
  })
})
