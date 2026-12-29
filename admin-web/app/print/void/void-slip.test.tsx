import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { VoidSlipData } from '@/lib/print/load-void-slip'
import PrintVoid, { VoidSlip } from './void-slip'

const slip: VoidSlipData = {
  eventKey: 'item:i1:1', menuItemId: 'm1', tableLabel: 'Bàn 5', itemName: 'Lạc rang', toppings: ['Tỏi ớt', 'Chanh'],
  quantity: 1, reason: 'Hết hàng', requestedByName: 'Lan', decidedByName: 'Thu', at: '2026-12-29T03:05:00Z',
}
const text = (el: React.ReactElement) => renderToStaticMarkup(el)

describe('VoidSlip — phiếu huỷ món', () => {
  it('có HUỶ MÓN, bàn, món × số lượng, topping, lý do, người xin, người duyệt, giờ Việt Nam', () => {
    const html = text(<VoidSlip slip={slip} />)
    for (const s of ['HUỶ MÓN', 'Bàn 5', 'Lạc rang ×1', '+ Tỏi ớt, Chanh', 'Lý do: Hết hàng', 'Người xin: Lan', 'Người duyệt: Thu', '10:05']) {
      expect(html).toContain(s)
    }
    expect(html).not.toContain('IN LẠI')
  })

  it('không ai xin, không lý do, không topping: bỏ hẳn các dòng đó', () => {
    const html = text(<VoidSlip slip={{ ...slip, requestedByName: null, reason: null, toppings: [] }} />)
    expect(html).not.toContain('Người xin')
    expect(html).not.toContain('Lý do')
    expect(html).not.toContain('+ ')
    expect(html).toContain('Người duyệt: Thu')
  })

  it('in lại: có IN LẠI; phần mềm in: có tên trạm', () => {
    expect(text(<VoidSlip slip={slip} reprint />)).toContain('HUỶ MÓN · IN LẠI')
    expect(text(<VoidSlip slip={slip} stationName="Bếp nướng" />)).toContain('HUỶ MÓN · Bếp nướng')
  })

  it('trang trình duyệt: khổ 80mm, đúng một liên', () => {
    const html = text(<PrintVoid slip={slip} reprint />)
    expect(html).toContain('size: 80mm auto')
    expect(html.split('<div class="lien">')).toHaveLength(2)
    expect(html).toContain('IN LẠI')
  })
})
