import { describe, expect, it } from 'vitest'
import type { ReservationRow } from '@/lib/actions/reservations'
import type { OpenTableSession } from '@/lib/actions/table-session'
import { LOST_TARGET, actionBlocked, pickTable, tableActionView, type TableAction, type TableActionData, type TableActionKind } from './table-action'

// 17:00 giờ VN ngày 02/01/2027
const NOW = Date.UTC(2027, 0, 2, 10, 0, 0)
const vn = (h: number, m = 0, day = 2) => new Date(Date.UTC(2027, 0, day, h - 7, m)).toISOString()
const tables = ['S31', 'S32', 'S33', 'S34', 'H11', 'H14'].map((n) => ({ id: n, table_number: n, area_id: n[0] }))

const session = (id: string, names: string[], total: number, over: Partial<OpenTableSession> = {}) => ({
  session_id: id, table_id: names[0], table_number: names.join(', '), tables: names.map((n) => ({ id: n, table_number: n })),
  status: 'open', total, unpaid_total: total, guest_name: null, party_size: null, ...over,
}) as OpenTableSession
const booking = (id: string, customerName: string, arrivalAt: string, tableIds: string[], over: Partial<ReservationRow> = {}) => ({
  reservationId: id, status: 'confirmed', customerName, partySize: 4, arrivalAt, tableIds, tableNumbers: tableIds,
  planningHoldMinutes: 120, sessionId: null, ...over,
}) as ReservationRow

const data = (over: Partial<TableActionData> = {}): TableActionData => ({ sessions: [], reservations: [], tables, now: NOW, ...over })
const act = (kind: TableActionKind, sourceId: string, target: string | null = null, fromTableId: string | null = null): TableAction => ({ kind, sourceId, fromTableId, target })
const keys = (m: ReadonlyMap<string, unknown>) => [...m.keys()].sort()

describe('chuyển bàn', () => {
  const vinh = session('s1', ['S31'], 953000, { guest_name: 'Chú Vinh', party_size: 8 })
  it('bấm được mọi bàn trống; bàn có khách và bàn đang giữ cho khách sắp đến thì không', () => {
    const d = data({ sessions: [vinh, session('s2', ['S33'], 1)], reservations: [booking('r1', 'Chị Hoa', vn(17, 30), ['S34'])] })
    expect(keys(tableActionView(act('move', 's1'), d).options)).toEqual(['H11', 'H14', 'S32'])
  })
  it('xem lại: từ → đến, tiền theo khách, nút ghi rõ bàn', () => {
    const v = tableActionView(act('move', 's1', 'H11'), data({ sessions: [vinh] }))
    expect(v.subtitle).toBe('Chú Vinh · 8 khách · 953.000đ')
    expect([...v.sourceTableIds, ...v.targetTableIds]).toEqual(['S31', 'H11'])
    expect(v.scopes).toEqual([])
    expect(v.review).toMatchObject({ confirm: 'Chuyển S31 sang H11', done: 'Đã chuyển S31 → H11', facts: ['Món và hoá đơn 953.000đ đi theo khách'], warnings: [] })
  })
  it('bàn đích có khách đặt muộn hơn: vẫn chọn được nhưng cảnh báo giờ', () => {
    const v = tableActionView(act('move', 's1', 'S34'), data({ sessions: [vinh], reservations: [booking('r1', 'Chị Hoa', vn(21), ['S34'])] }))
    expect(v.review?.warnings).toEqual(['S34 có khách đặt lúc 21:00. Từ 20:00 khách không tự gọi món qua QR được.'])
  })
  it('máy khác vừa mở bàn đích: bỏ lựa chọn, báo chọn lại, không còn gì để xác nhận', () => {
    const v = tableActionView(act('move', 's1', 'H11'), data({ sessions: [vinh, session('s2', ['H11'], 0)] }))
    expect([v.target, v.review, v.sourceGone]).toEqual([null, null, false])
    expect(v.problem).toContain('không còn dùng được')
  })
  it('mâm nhiều bàn: cả mâm dồn về một bàn, hoặc đổi riêng một bàn', () => {
    const d = data({ sessions: [session('s1', ['S31', 'S32'], 100000)] })
    const all = tableActionView(act('move', 's1', 'H11'), d)
    expect(all.scopes.map((s) => s.label)).toEqual(['Cả mâm', 'Chỉ S31', 'Chỉ S32'])
    expect(all.review).toMatchObject({ confirm: 'Chuyển cả mâm sang H11', facts: ['S31, S32 dồn về một bàn H11', 'Món và hoá đơn 100.000đ đi theo khách'] })
    const one = tableActionView(act('move', 's1', 'H11', 'S32'), d)
    expect([...one.sourceTableIds]).toEqual(['S32'])
    expect(one.review).toMatchObject({ confirm: 'Chuyển S32 sang H11', facts: ['Khách ngồi S31, H11, vẫn chung hoá đơn'] })
  })
  it('bàn nguồn vừa đóng, hoặc bàn cần đổi đã rời mâm: chỉ còn thoát', () => {
    expect(tableActionView(act('move', 's1', 'H11'), data()).sourceGone).toBe(true)
    expect(tableActionView(act('move', 's1', 'H11', 'S32'), data({ sessions: [vinh] })).sourceGone).toBe(true)
  })
})

describe('thêm bàn, nhập bàn', () => {
  const a = session('s1', ['S31'], 953000)
  it('thêm bàn: ngồi cả hai, chung hoá đơn', () => {
    expect(tableActionView(act('add', 's1', 'S32'), data({ sessions: [a] })).review).toMatchObject({
      confirm: 'Thêm S32 vào S31', facts: ['Khách ngồi S31, S32', 'Vẫn chung một hoá đơn 953.000đ'],
    })
  })
  it('nhập bàn: bấm bàn nào của mâm kia cũng là cả mâm đó', () => {
    const d = data({ sessions: [a, session('s2', ['S33', 'S34'], 412000), session('s3', ['H11'], 5, { status: 'closed' })] })
    const v = tableActionView(act('join', 's1'), d)
    expect(keys(v.options)).toEqual(['S33', 'S34'])
    const picked = tableActionView(pickTable(act('join', 's1'), v, 'S34'), d)
    expect([...picked.targetTableIds]).toEqual(['S33', 'S34'])
    expect(picked.review).toMatchObject({ confirm: 'Nhập S31 vào S33, S34', facts: ['Chung một hoá đơn 1.365.000đ', 'Khách vẫn ngồi S31 và S33, S34'] })
  })
  it('có giảm giá: không tự cộng tổng; giảm giá của bàn nhập vào sẽ mất thì phải cảnh báo', () => {
    const d = data({ sessions: [{ ...a, bill_discount_type: 'percent', bill_discount_value: 10 }, session('s2', ['S33'], 412000)] })
    const review = tableActionView(act('join', 's1', 's2'), d).review!
    expect(review.facts[0]).toBe('Chung một hoá đơn, tổng tính lại sau khi nhập')
    expect(review.warnings).toEqual(['Giảm giá của S31 sẽ bị bỏ. Cần thì đặt lại ở S33.'])
  })
})

describe('khách đặt chưa đến', () => {
  const hoa = booking('hoa', 'Chị Hoa', vn(18, 30), ['S34'], { partySize: 6 })
  const nam = booking('nam', 'Anh Nam', vn(19), ['H14'])
  it('đổi bàn hai khách: mỗi khách một dòng, nhắc in lại phiếu đã in', () => {
    const d = data({ reservations: [hoa, nam], printedReservationIds: new Set(['hoa']) })
    expect(keys(tableActionView(act('resSwap', 'hoa'), d).options)).toEqual(['H14'])
    const v = tableActionView(act('resSwap', 'hoa', 'nam'), d)
    expect(v.review).toMatchObject({
      rows: [{ who: 'Chị Hoa', detail: '18:30 · 6 khách', from: 'S34', to: 'H14' }, { who: 'Anh Nam', detail: '19:00 · 4 khách', from: 'H14', to: 'S34' }],
      warnings: ['Phiếu bếp của Chị Hoa đã in với S34. Đổi xong nhớ in lại phiếu.'],
      done: 'Đã đổi: Chị Hoa → H14 · Anh Nam → S34',
    })
  })
  it('một bàn có hai khách đặt trong ngày: lấy người đến sớm trước và cho chọn lại đúng người', () => {
    const lan = booking('lan', 'Chị Lan', vn(21, 30), ['H14'])
    const d = data({ reservations: [hoa, lan, booking('nam', 'Anh Nam', vn(18), ['H14'])] })
    const open = tableActionView(act('resSwap', 'hoa'), d)
    // Chị Hoa 18:30 sang H14 vướng Anh Nam 18:00 nếu đổi với Chị Lan → chỉ Anh Nam đổi được.
    expect(open.options.get('H14')).toEqual(['nam'])
    const early = data({ reservations: [booking('hoa', 'Chị Hoa', vn(18), ['S34'], { planningHoldMinutes: 60 }), booking('a', 'Anh Ba', vn(18), ['H14'], { planningHoldMinutes: 60 }), booking('b', 'Bà Tư', vn(23), ['H14'], { planningHoldMinutes: 60 })] })
    const first = tableActionView(act('resSwap', 'hoa'), early)
    expect(pickTable(act('resSwap', 'hoa'), first, 'H14').target).toBe('a')
  })
  it('cho chọn đổi với ai khi cả hai khách của bàn đó đều đổi được', () => {
    const d = data({ reservations: [
      booking('x', 'Chị Hoa', vn(20, 30), ['S34'], { planningHoldMinutes: 30 }),
      booking('a', 'Anh Ba', vn(18), ['H14'], { planningHoldMinutes: 60 }),
      booking('b', 'Bà Tư', vn(23), ['H14'], { planningHoldMinutes: 30 }),
    ] })
    const v = tableActionView(act('resSwap', 'x', 'b'), d)
    expect(v.choices).toEqual([{ id: 'a', label: '18:00 · Anh Ba' }, { id: 'b', label: '23:00 · Bà Tư' }])
    expect(v.review?.rows[1].who).toBe('Bà Tư')
  })
  it('không đổi được với: khách ngày khác, chưa duyệt, đã đến, đang xin điều chỉnh, vướng khách thứ ba', () => {
    const blocked = (o: ReservationRow, over: Partial<TableActionData> = {}) => tableActionView(act('resSwap', 'hoa'), data({ reservations: [hoa, o], ...over })).options.size
    expect(blocked(nam)).toBe(1)
    expect(blocked({ ...nam, arrivalAt: vn(19, 0, 3) })).toBe(0)
    expect(blocked({ ...nam, status: 'pending' })).toBe(0)
    expect(blocked({ ...nam, sessionId: 's9' })).toBe(0)
    expect(blocked({ ...nam, status: 'change_requested' })).toBe(0)
    expect(blocked(nam, { reservations: [hoa, nam, booking('z', 'Ông Sáu', vn(20, 45), ['S34'])] })).toBe(0)
  })
  it('bàn đang có người ngồi (mig 109): còn hơn 60 phút thì đổi được kèm nhắc, vào 60 phút thì không', () => {
    const lunch = [session('s1', ['H14'], 1)]
    const far = tableActionView(act('resSwap', 'hoa', 'nam'), data({ reservations: [hoa, nam], sessions: lunch }))
    expect(far.review?.warnings).toEqual(['H14 đang có khách ngồi. Chị Hoa đến lúc 18:30, nhớ xếp bàn trước giờ đó.'])
    const near = data({ reservations: [hoa, nam], sessions: lunch, now: NOW + 30 * 60_000 })
    expect(tableActionView(act('resSwap', 'hoa'), near).options.size).toBe(0)
    expect(keys(tableActionView(act('resMove', 'hoa'), near).options)).not.toContain('H14')
    expect(keys(tableActionView(act('resMove', 'nam'), data({ reservations: [nam], sessions: [session('s1', ['S31'], 1)] })).options)).toContain('S31')
  })
  it('hai khách khác giờ chung một bàn: bàn chung vẫn là lựa chọn', () => {
    const lunch = booking('trua', 'Anh Ba', vn(12), ['S31', 'S32'], { planningHoldMinutes: 360 })
    const late = booking('toi', 'Bà Tư', vn(20), ['S31'])
    expect(keys(tableActionView(act('resSwap', 'trua'), data({ reservations: [lunch, late] })).options)).toEqual(['S31'])
  })
  it('bàn đã mất không tự được chọn lại khi trống trở lại', () => {
    expect(tableActionView(act('resMove', 'hoa', LOST_TARGET), data({ reservations: [hoa] }))).toMatchObject({ target: null, review: null })
    expect(tableActionView(act('resMove', 'hoa', LOST_TARGET), data({ reservations: [hoa] })).problem).toContain('chọn bàn khác')
  })
  it('chuyển sang bàn trống: gửi đúng bộ bàn mới, bàn vướng giờ khách khác thì không bấm được', () => {
    const two = booking('two', 'Anh Ba', vn(19), ['S31', 'S32'])
    const d = data({ reservations: [two, hoa] })
    expect(keys(tableActionView(act('resMove', 'two'), d).options)).toEqual(['H11', 'H14', 'S33'])
    expect(tableActionView(act('resMove', 'two', 'H11', 'S32'), d).review?.tableIds).toEqual(['S31', 'H11'])
    expect(tableActionView(act('resMove', 'two', 'H11'), d).review).toMatchObject({ tableIds: ['H11'], confirm: 'Chuyển Anh Ba sang H11' })
  })
  it('khách vừa được nhận ở máy khác: thoát', () => {
    expect(tableActionView(act('resSwap', 'hoa', 'nam'), data({ reservations: [{ ...hoa, sessionId: 's1', status: 'arrived' }, nam] })).sourceGone).toBe(true)
  })
})

describe('ô thao tác bị khoá kèm lý do', () => {
  it('nói đúng lý do', () => {
    const full = tables.map((t) => session(`s-${t.id}`, [t.id], 1))
    expect(actionBlocked('move', 's-S31', data({ sessions: full }))).toBe('Hết bàn trống')
    expect(actionBlocked('join', 's1', data({ sessions: [session('s1', ['S31'], 1)] }))).toBe('Không có bàn khác')
    const r = booking('hoa', 'Chị Hoa', vn(18, 30), ['S34'])
    expect(actionBlocked('resSwap', 'hoa', data({ reservations: [r] }))).toBe('Chưa có khách đổi được')
    expect(actionBlocked('resMove', 'hoa', data({ reservations: [{ ...r, status: 'change_requested' }] }))).toBe('Xử lý điều chỉnh trước')
    expect(actionBlocked('resMove', 'hoa', data({ reservations: [r] }))).toBeNull()
  })
})
