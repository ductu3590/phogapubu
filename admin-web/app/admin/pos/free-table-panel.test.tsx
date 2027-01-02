import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import PosBillPanel from './bill-panel'

// Bố cục B: bấm bàn trống mở thẳng hộp gọi món, cột phải KHÔNG còn bảng "1 bàn trống" — bill panel không có bill thì không vẽ gì.
describe('PosBillPanel — không còn bảng 1 bàn trống', () => {
  it('không bill → không vẽ gì', () => {
    const html = renderToStaticMarkup(
      <PosBillPanel now={Date.now()} loadDebtCustomers={async () => ({ ok: true, customers: [] })} selected={null} picked={[]} tableActionBlocked={{ move: null, add: null, join: null }} onTableAction={vi.fn()}
        trayColors={new Map()} busy={false}
        onPay={vi.fn()} onPrint={vi.fn()} onReset={vi.fn()}
        onReleaseHost={vi.fn()} onConfirmOrder={vi.fn()} onRejectOrder={vi.fn()}
        onPrintOrder={vi.fn()} onOpenManualOrder={vi.fn()} onVoidOrderItem={vi.fn()} onSetItemQuantity={async () => ({ ok: true })} onRestoreOrderItem={vi.fn()} onSetDiscount={async () => ({ ok: true })} onClearPick={vi.fn()} onEditInfo={vi.fn()}
        onDismiss={vi.fn()} preorders={[]} onPrintPreorder={async () => ({ ok: true })} />,
    )
    expect(html).toBe('')
  })
})
