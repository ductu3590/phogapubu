import { describe, expect, it } from 'vitest'
import type { OrderSlip } from '@/app/print/order/print-order'
import { asReprint } from './order-slip-view'

const slip = { tableLabel: 'Bàn 1', items: [] } as unknown as OrderSlip

describe('asReprint', () => {
  it('phiếu thường và phiếu đặt trước gốc thành phiếu in lại, không sửa bản gốc', () => {
    expect(asReprint(slip).preorderPrintKind).toBe('reprint')
    expect(asReprint({ ...slip, preorderPrintKind: 'original' }).preorderPrintKind).toBe('reprint')
    expect(slip.preorderPrintKind).toBeUndefined()
  })
  it('phiếu điều chỉnh giữ nguyên', () => {
    expect(asReprint({ ...slip, preorderPrintKind: 'adjustment' }).preorderPrintKind).toBe('adjustment')
  })
})
