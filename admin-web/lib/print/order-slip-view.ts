import type { OrderSlip } from '@/app/print/order/print-order'

// Phiếu in lại phải có chữ IN LẠI (trông như mới thì bếp làm món hai lần) — dùng chung cho trang in trình duyệt
// và trang của phần mềm in. Phiếu điều chỉnh của đặt trước giữ nguyên tiêu đề riêng.
export function asReprint(slip: OrderSlip): OrderSlip {
  return slip.preorderPrintKind === 'adjustment' ? slip : { ...slip, preorderPrintKind: 'reprint' }
}
