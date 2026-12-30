import type { ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import PrintBill from '@/app/print/bill/print-bill'
import { buildTestBill } from '@/lib/print/test-bill'

// Các hoá đơn mẫu để so ảnh. File này do Vite nạp (xem render-bill.ts), không nạp thẳng trong Playwright:
// Playwright dịch JSX sang kiểu riêng của nó nên React không vẽ được.

type Props = ComponentProps<typeof PrintBill>
type Bill = Props['bill']

const store = {
  name: 'Bia lẩu Bảo Lương',
  address: '236 Bảo Lương, Ngã 5 Bảo Lương, P. Yên Bái, Lào Cai',
  phone: '0826325523',
}
const PRINTED_AT = '2026-12-20T12:45:00.000Z'
const OPENED_AT = '2026-12-20T11:25:00.000Z'

const base = (): Bill => {
  const bill = buildTestBill(store, new Date(PRINTED_AT))
  bill.sessions[0].opened_at = OPENED_AT
  bill.sessions[0].tables = 'Bàn 12'
  return bill
}

const thuong = (): Bill => {
  const bill = base()
  bill.sessions[0].items.push(
    { name: 'Bia hơi (Cốc) + Đá', quantity: 4, price: 10_000, line_total: 40_000 },
    { name: 'Nem chua', quantity: 1, price: 0, line_total: 0, is_gift: false, void_type: 'cancelled', void_reason: 'Hết món' },
    { name: 'Lạc rang', quantity: 2, price: 0, line_total: 0, is_gift: true, void_type: 'gift', void_reason: 'Khách quen' },
    { name: 'Khăn lạnh', quantity: 3, price: 0, line_total: 0, is_gift: true },
  )
  bill.sessions[0].qty_changes = [
    { name: 'Bia hơi (Cốc)', old_quantity: 6, new_quantity: 4, reason: 'Bấm nhầm', changed_at: PRINTED_AT },
  ]
  bill.sessions[0].subtotal = 240_000
  bill.grand_total = 240_000
  return bill
}

const nhieuMam = (): Bill => {
  const bill = base()
  const s = bill.sessions[0]
  bill.sessions.push(
    { ...s, session_id: 'm2', tables: 'Bàn 13, Bàn 14', is_open_ordering: true, opened_at: PRINTED_AT, subtotal: 90_000, items: [{ name: 'Lẩu gà lá é', quantity: 1, price: 90_000, line_total: 90_000 }] },
    { ...s, session_id: 'm3', tables: 'Bàn 15', subtotal: 0, items: [] },
  )
  bill.grand_total = 290_000
  return bill
}

const giamGia = (): Bill => {
  const bill = base()
  bill.sessions[0].discount = 20_000
  bill.sessions[0].discount_label = '10%'
  bill.grand_discount = 20_000
  bill.grand_total = 180_000
  return bill
}

const daThu = (): Bill => ({
  ...base(),
  payments: [
    { instrument: 'cash', amount: 100_000 },
    { instrument: 'bank', amount: 40_000 },
    { instrument: 'debt', amount: 60_000 },
  ],
  cash_given: 150_000,
  change_amount: 50_000,
  debt_customer_name: 'Công ty Hoà Bình',
})

export const QR: NonNullable<Props['qr']> = {
  payload: '00020101021238570010A00000072701270006970436011300110012345670208QRIBFTTA530370454062000005802VN62170813BAN 12 A1B2C363047A8C',
  amount: 200_000,
  memo: 'BAN 12 A1B2C3',
  bankName: 'Vietcombank',
  accountNumber: '0011001234567',
  accountName: 'DO DUC TU',
}

export const CASES: Record<string, () => Props> = {
  thuong: () => ({ bill: thuong() }),
  'nhieu-mam': () => ({ bill: nhieuMam() }),
  'giam-gia': () => ({ bill: giamGia() }),
  'da-thu': () => ({ bill: daThu() }),
  'co-qr': () => ({ bill: base(), qr: QR }),
  'in-thu': () => ({ bill: base(), testMode: true }),
  'khong-dia-chi': () => ({ bill: { ...base(), store: { name: store.name, address: null, phone: null } } }),
}

/** Ca khó cho khổ 72mm: tên dài (có từ không dấu cách), tiền tám chín chữ số, đủ mọi dòng tiền. */
const DAI = 'BiaHoiHaNoiThungHaiMuoiBonLonLoaiDacBietUongTaiCho'
export const billDai = (): Props => {
  const bill = nhieuMam()
  bill.store = { name: `Vườn bia Yên Garden Lào Cai ${DAI}`, address: `${store.address} ${DAI}`, phone: '0826325523 - 0912345678 - 02143123456' }
  bill.sessions[0].tables = `Bàn 12, Bàn 13, Bàn 14 ${DAI}`
  bill.sessions[0].items = [
    { name: 'Lẩu gà lá é nấu măng chua kèm rau rừng Tây Bắc (nồi lớn 6 người ăn)', quantity: 100, price: 1_234_567, line_total: 123_456_700 },
    { name: DAI, quantity: 100, price: 9_000_000, line_total: 900_000_000 },
  ]
  bill.sessions[0].qty_changes = [{ name: DAI, old_quantity: 120, new_quantity: 100, reason: 'Bấm nhầm', changed_at: PRINTED_AT }]
  bill.sessions[0].subtotal = 1_023_456_700
  bill.sessions[0].discount = 23_456_700
  bill.grand_discount = 23_456_700
  bill.grand_total = 1_000_090_000
  bill.payments = [{ instrument: 'bank', amount: 500_090_000 }, { instrument: 'debt', amount: 500_000_000 }]
  bill.debt_customer_name = `Công ty ${DAI}`
  return { bill, qr: { ...QR, accountName: `CONG TY ${DAI.toUpperCase()}` } }
}
export const renderBill = (props: Props) => renderToStaticMarkup(<PrintBill {...props} />)

/** HTML của một hoá đơn mẫu; extra đè thêm prop. */
export const renderCase = (name: string, extra: Partial<Props> = {}) =>
  renderBill({ ...CASES[name](), ...extra })
