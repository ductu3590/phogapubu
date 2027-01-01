import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { parseStaffPreorders } from '@/lib/staff-preorders'
import StaffNav from '../staff-nav'
import { StaffPreordersContext } from '../preorders-provider'
import StaffPreordersClient from './preorders-client'

vi.mock('next/navigation', () => ({ usePathname: () => '/staff/preorders' }))

const rows = parseStaffPreorders([
  { reservation_id: 'a', customer_name: 'Anh Dũng', party_size: 4, arrival_at: '2027-01-01T10:45:00Z', table_numbers: ['S25'], kitchen: null, items: [] },
  { reservation_id: 'b', customer_name: 'Anh Minh', party_size: 12, arrival_at: '2027-01-01T11:30:00Z', table_numbers: ['T5', 'T6'], kitchen: 'sent', note: 'có 3 trẻ em',
    items: [{ name: 'Gà đồi nướng', quantity: 2, note: 'ít cay', toppings: [] }] },
])
const now = Date.parse('2027-01-01T11:05:00Z')
const view = (value: Partial<Parameters<typeof StaffPreordersContext.Provider>[0]['value']>, node = <StaffPreordersClient />) =>
  renderToStaticMarkup(<StaffPreordersContext.Provider value={{ enabled: true, rows, error: null, now, ...value }}>{node}</StaffPreordersContext.Provider>)

describe('tab Đặt trước của nhân viên', () => {
  it('theo bàn: giờ, bàn, khách, món, ghi chú, đã báo bếp chưa; không có giá', () => {
    const html = view({})
    for (const t of ['17:45', 'S25', 'Trễ 20 phút', 'chưa chọn món', '18:30', 'T5, T6', 'Còn 25 phút', 'đã báo bếp', 'Gà đồi nướng', '(ít cay)', 'Ghi chú: có 3 trẻ em']) expect(html).toContain(t)
    expect(html).not.toContain('đ</')
  })

  it('gom món: tổng từng món và bàn chưa chọn món', () => {
    const html = view({}, <StaffPreordersClient defaultView="dishes" />)
    for (const t of ['18:30 T5, T6: 2 (ít cay)', 'Chưa chọn món: S25 (17:45)']) expect(html).toContain(t)
  })

  it('lỗi mạng: giữ danh sách cũ, báo thêm; chưa có gì thì không quay "Đang tải" mãi', () => {
    expect(view({ error: 'mất mạng' })).toContain('Gà đồi nướng')
    expect(view({ error: 'mất mạng', rows: null })).not.toContain('Đang tải')
    expect(view({ rows: [] })).toContain('không còn khách đặt nào')
  })

  it('thanh tab: có số đếm; quán không nhận đặt bàn thì không có tab', () => {
    expect(view({}, <StaffNav />)).toContain('Đặt trước 2')
    expect(view({ rows: [] }, <StaffNav />)).toMatch(/Đặt trước</)
    expect(view({ enabled: false }, <StaffNav />)).not.toContain('Đặt trước')
  })
})
