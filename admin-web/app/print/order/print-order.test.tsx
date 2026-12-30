import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { asReprint } from '@/lib/print/order-slip-view'
import PrintOrder, { KitchenSlip, type OrderSlip } from './print-order'

const slip: OrderSlip = {
  storeName: 'Bia lẩu Bảo Lương', storePhone: null, tableLabel: 'Bàn 2',
  createdAt: '2026-09-23T12:00:00.000Z', orderNote: null, orderTotal: 120000,
  sessionTotal: 120000, orderSource: 'reservation_preorder',
  items: [{ key: 'i1', menuItemId: 'm1', name: 'Lẩu gà', quantity: 1, price: 120000, note: null, toppings: [], isGift: false }],
}

describe('PrintOrder — phiếu preorder Bảo Lương', () => {
  it('in giá trên liên bếp để hai liên cùng nội dung tiền, tránh phát nhầm phiếu', () => {
    const kitchenSlip = renderToStaticMarkup(<PrintOrder slip={slip} />).split('<div class="lien">')[1]
    expect(kitchenSlip).toContain('120.000')
  })
})

describe('PrintOrder — phiếu bàn ngắn gọn (2026-10-12, thay quyết định PA-5 in địa chỉ trên phiếu bàn)', () => {
  const lienBan = (s: OrderSlip) => renderToStaticMarkup(<PrintOrder slip={s} />).split('<div class="lien">')[2]
  const lienBep = (s: OrderSlip) => renderToStaticMarkup(<PrintOrder slip={s} />).split('<div class="lien">')[1]
  const day = { ...slip, storeAddress: '236 Bảo Lương, Ngã 5 Bảo Lương, P. Yên Bái, Lào Cai', storePhone: '0826325523' }

  it('phiếu bàn KHÔNG in địa chỉ / SĐT / lời dặn dài; phiếu bếp cũng không', () => {
    const ban = lienBan(day)
    expect(ban).not.toContain('236 Bảo Lương')
    expect(ban).not.toContain('0826325523')
    expect(ban).not.toContain('KHÔNG phải hoá đơn')
    expect(lienBep(day)).not.toContain('236 Bảo Lương')
  })

  it('phiếu bàn có tên quán, bàn, ô tick, tiền lần này + cả bàn, và dòng mevo.vn', () => {
    const ban = lienBan(day)
    expect(ban).toContain('Bia lẩu Bảo Lương')
    expect(ban).toContain('Bàn 2')
    expect(ban).toContain('☐ Lẩu gà x1')
    expect(ban).toContain('Lần này')
    expect(ban).toContain('Cả bàn (tạm tính)')
    expect(ban).toContain('mevo.vn')
  })

  it('phiếu bếp không có quảng cáo MEVO', () => {
    expect(lienBep(day)).not.toContain('mevo.vn')
  })
})

describe('KitchenSlip — tuỳ chọn giá và tên trạm (chế độ phần mềm in)', () => {
  it('showPrices=false: không in giá, không in Tổng phiếu, vẫn có số lượng', () => {
    const bep = renderToStaticMarkup(<KitchenSlip slip={slip} showPrices={false} />)
    expect(bep).not.toContain('120.000')
    expect(bep).not.toContain('Tổng phiếu')
    expect(bep).toContain('x1')
  })
  it('mặc định vẫn in giá như quyết định 2026-09-23', () => {
    expect(renderToStaticMarkup(<KitchenSlip slip={slip} />)).toContain('120.000')
  })
  it('có stationName thì in tên trạm ở tiêu đề', () => {
    expect(renderToStaticMarkup(<KitchenSlip slip={slip} stationName="Bếp nướng" />)).toContain('Bếp nướng')
  })
  it('món tặng vẫn in trên phiếu bếp khi không in giá', () => {
    const tang = { ...slip, items: [{ ...slip.items[0], name: 'Lạc rang', isGift: true }] }
    expect(renderToStaticMarkup(<KitchenSlip slip={tang} showPrices={false} />)).toContain('Lạc rang')
  })
})

describe('phiếu bếp riêng, tên người gọi, IN LẠI', () => {
  it('kitchenOnly: đúng một liên, ghi tên thu ngân', () => {
    const html = renderToStaticMarkup(<PrintOrder kitchenOnly slip={{ ...slip, orderSource: 'pos', callerName: 'Hùng' }} />)
    expect(html.split('<div class="lien">')).toHaveLength(2)
    expect(html).toContain('Thu ngân: Hùng')
    expect(html).not.toContain('Khách tự gọi')
    expect(html).not.toContain('2 liên')
  })
  it('đơn khách không có tên: giữ nhãn Khách tự gọi', () => {
    expect(renderToStaticMarkup(<KitchenSlip slip={{ ...slip, orderSource: 'customer_zalo' }} />)).toContain('Khách tự gọi')
  })
  it('phiếu đặt trước có preorderRevision giữ nhãn cũ', () => {
    expect(renderToStaticMarkup(<KitchenSlip slip={{ ...slip, preorderRevision: 3 }} />)).toContain('Đặt trước · v3')
  })
  it('asReprint: tiêu đề có IN LẠI', () => {
    expect(renderToStaticMarkup(<PrintOrder slip={asReprint(slip)} />)).toContain('PHIẾU BẾP · IN LẠI')
  })
})

describe('Phiếu món đặt trước — bếp phải biết khách nào, bàn nào, mấy giờ đến', () => {
  const datTruoc: OrderSlip = {
    ...slip, tableLabel: 'S21, S22', preorderPrintKind: 'original', preorderRevision: 1,
    createdAt: '2026-12-30T09:58:54.000Z',
    reservation: { customerName: 'Anh Hùng', arrivalAt: '2026-12-30T11:30:00.000Z', partySize: 12 },
  }
  const cacLien = (s: OrderSlip) => renderToStaticMarkup(<PrintOrder slip={s} />).split('<div class="lien">').slice(1)

  it('in đủ 2 liên, liên nào cũng có tên khách, số khách, số bàn và giờ đến theo giờ Việt Nam', () => {
    const lien = cacLien(datTruoc)
    expect(lien).toHaveLength(2)
    for (const l of lien) {
      expect(l).toContain('Anh Hùng')
      expect(l).toContain('12 khách')
      expect(l).toContain('S21, S22')
      expect(l).toContain('18:30')
      expect(l).toContain('30/12')
    }
  })
  it('phiếu bếp ra máy in bếp (phần mềm in) cũng có đủ', () => {
    const bep = renderToStaticMarkup(<KitchenSlip slip={datTruoc} showPrices={false} />)
    expect(bep).toContain('Anh Hùng')
    expect(bep).toContain('18:30')
  })
  it('đơn thường không có khối khách đặt', () => {
    expect(cacLien({ ...slip, orderSource: 'staff' }).join('')).not.toContain('KHÁCH ĐẾN')
  })
})
