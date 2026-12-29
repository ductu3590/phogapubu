import type { SessionsBill } from '@/lib/actions/table-session'
import type { BillQr } from '@/lib/bill-qr'
import { buildTestBill } from './test-bill'

const GIAM = 20_000
const NGOI_PHUT = 80

/**
 * Bill mẫu cho khung xem trước của trang "Mẫu hoá đơn": món của phiếu in thử, thêm món tặng, giảm giá và QR để chủ quán
 * thấy đủ các dòng có thể có trên hoá đơn. Tên, địa chỉ, SĐT là của quán; còn trống thì ghi rõ thay vì bỏ dòng.
 */
export function buildPreviewBill(
  store: { name: string | null; address: string | null; phone: string | null },
  now: Date,
): { bill: SessionsBill; qr: BillQr } {
  const bill = buildTestBill(store, now)
  const [s] = bill.sessions
  bill.store.address ??= 'Địa chỉ: Quán chưa nhập'
  bill.store.phone ??= 'Quán chưa nhập'
  s.opened_at = new Date(now.getTime() - NGOI_PHUT * 60_000).toISOString()
  s.items.push({ name: 'Món tặng mẫu', quantity: 1, price: 0, line_total: 0, is_gift: true, void_type: 'gift' })
  s.discount = GIAM
  s.discount_label = '10%'
  bill.grand_discount = GIAM
  bill.grand_total = s.subtotal - GIAM
  return {
    bill,
    qr: {
      // Cố ý KHÔNG phải mã VietQR: lỡ quét màn hình cũng không chuyển tiền cho ai. Dài cỡ mã thật để hình giống thật.
      payload: 'MEVO - MA QR MAU DE XEM TRUOC HOA DON - KHONG DUNG DE CHUYEN KHOAN - QUET MA TREN HOA DON THAT DE TRA TIEN CHO QUAN - MEVO.VN',
      amount: bill.grand_total,
      memo: 'BAN MAU',
      bankName: 'Ngân hàng mẫu',
      accountNumber: '0000000000',
      accountName: 'TEN CHU TAI KHOAN',
    },
  }
}
