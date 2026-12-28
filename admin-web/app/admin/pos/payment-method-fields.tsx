'use client'

import type { ReactNode } from 'react'
import { Banknote, Landmark, NotebookPen, Split } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/field'
import { cashChange, cashSuggestions, formatVndInput, parseVnd } from '@/lib/cash-change'
import { cashGivenError, type PayMethod } from '@/lib/collect-payment'
import { cn } from '@/lib/utils'
import type { BillQr } from '@/lib/bill-qr'
import PaymentVietQr from './payment-vietqr'

// Phần chọn phương thức + ô tiền của màn Thanh toán POS (mig 112a). KHÔNG giữ state: PaymentView giữ chữ
// đang gõ và dựng p_lines (buildPaymentLines). Tiền khách đưa / tiền thối so với PHẦN TIỀN MẶT, không so
// cả bill. Số phải thu vẫn do server tự tính và kiểm.

const dong = (n: number) => n.toLocaleString('vi-VN') + 'đ'

// [giá trị, chữ tắt trên nút, tên đầy đủ (rê chuột + trình đọc màn hình), icon]
const METHODS: readonly [PayMethod, string, string, ReactNode][] = [
  ['cash', 'TM', 'Tiền mặt', <Banknote key="cash" />],
  ['bank', 'CK', 'Chuyển khoản', <Landmark key="bank" />],
  ['mixed', 'KH', 'Kết hợp', <Split key="mixed" />],
  ['debt', 'NỢ', 'Ghi nợ', <NotebookPen key="debt" />],
]

export default function PaymentMethodFields({
  method, total, cashPart, bankPart, qr, cashText, bankText, givenText, mixedError,
  onMethod, onCashText, onBankText, onGivenText, debtRest = false, debtPart = 0, onDebtRest,
}: {
  method: PayMethod
  /** Khách cần trả cả bill. */
  total: number
  /** Phần tiền mặt hiện tại: cả bill khi 'cash', 0 khi 'bank' / 'debt', ô tiền mặt khi 'mixed'. */
  cashPart: number
  /** Phần chuyển khoản hiện tại (paymentDraft). Một nguồn: nhắc nghe loa (và mã QR của Plan D) đọc số này. */
  bankPart: number
  /** Mã VietQR cho phần chuyển khoản; null/không truyền = không hiện (chưa khai tài khoản, số tiền 0, chia lệch). */
  qr?: BillQr | null
  cashText: string
  bankText: string
  givenText: string
  /** Lỗi chia hai khoản ('Tổng hai khoản phải đúng …'); null = không hiện. */
  mixedError: string | null
  onMethod: (m: PayMethod) => void
  onCashText: (t: string) => void
  onBankText: (t: string) => void
  onGivenText: (t: string) => void
  /** Mig 123: Kết hợp + ghi nợ phần còn lại (hai ô không phải cộng đúng tổng, phần thiếu là nợ). */
  debtRest?: boolean
  /** Phần ghi nợ hiện tại (debtPartOf các dòng sẽ gửi). */
  debtPart?: number
  onDebtRest?: (v: boolean) => void
}) {
  const given = parseVnd(givenText)
  const givenError = cashGivenError(given)
  const change = cashChange(cashPart, given)
  // Đang lệch thì số chuyển khoản chưa chốt → chưa nhắc nghe loa.
  const bankAmount = mixedError ? 0 : bankPart
  const showGiven = method !== 'bank' && cashPart > 0

  return (
    <>
      <section className="mt-3">
        <p className="mb-2 text-[12px] font-bold tracking-wide text-slate-700 uppercase">Phương thức thu tiền thực tế</p>
        <div role="radiogroup" aria-label="Phương thức thu tiền" className="grid grid-cols-2 gap-2 min-[480px]:grid-cols-4">
          {METHODS.map(([value, short, label, icon]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={method === value}
              aria-label={label}
              title={label}
              onClick={() => onMethod(value)}
              className={cn(
                'flex min-h-12 cursor-pointer items-center justify-center gap-1.5 rounded-lg border-2 px-1 text-sm font-bold transition-colors [&>svg]:size-4 [&>svg]:shrink-0',
                method === value ? 'border-orange-600 bg-orange-50 text-orange-700' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300',
              )}
            >
              {icon}{short}
            </button>
          ))}
        </div>
      </section>

      {method === 'mixed' && (
        <div className="mt-3 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-[13px] font-semibold text-slate-700" htmlFor="pos-mixed-cash">
              Tiền mặt (VND)
              <Input
                id="pos-mixed-cash"
                inputMode="numeric"
                autoComplete="off"
                placeholder="0"
                value={cashText}
                onChange={(e) => onCashText(formatVndInput(e.target.value))}
                className="mt-1 text-lg font-bold tabular"
              />
            </label>
            <label className="block text-[13px] font-semibold text-slate-700" htmlFor="pos-mixed-bank">
              Chuyển khoản (VND)
              <Input
                id="pos-mixed-bank"
                inputMode="numeric"
                autoComplete="off"
                placeholder="0"
                value={bankText}
                onChange={(e) => onBankText(formatVndInput(e.target.value))}
                className="mt-1 text-lg font-bold tabular"
              />
            </label>
          </div>
          <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700" htmlFor="pos-debt-rest">
            <input
              id="pos-debt-rest"
              type="checkbox"
              checked={debtRest}
              onChange={(e) => onDebtRest?.(e.target.checked)}
              className="size-4 accent-orange-600"
            />
            Ghi nợ phần còn lại
          </label>
          {debtRest ? (
            <p className="flex items-baseline justify-between rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-orange-800 tabular">
              <span className="text-sm font-semibold">Ghi nợ: {dong(debtPart)}</span>
              <span className="text-[12px]">phần còn lại của {dong(total)}</span>
            </p>
          ) : (
            <p className="text-[12px] text-slate-500">Gõ một ô, ô kia tự điền phần còn lại của {dong(total)}.</p>
          )}
          {mixedError && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 tabular">
              {mixedError}
            </p>
          )}
        </div>
      )}

      {method === 'debt' && (
        <p className="mt-3 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2.5 text-sm font-semibold text-orange-800 tabular">
          Ghi nợ toàn bộ {dong(debtPart)}
        </p>
      )}

      {showGiven && (
        <div className="mt-3 space-y-3">
          <label className="block text-[13px] font-semibold text-slate-700" htmlFor="pos-cash-given">
            {method === 'mixed' ? 'Tiền khách đưa cho phần tiền mặt (VND)' : 'Tiền khách đưa (VND)'}
            <Input
              id="pos-cash-given"
              inputMode="numeric"
              autoComplete="off"
              placeholder={cashPart.toLocaleString('vi-VN')}
              value={givenText}
              onChange={(e) => onGivenText(formatVndInput(e.target.value))}
              className="mt-1 text-lg font-bold tabular"
            />
            <span className="mt-1 block text-[12px] font-normal text-slate-500">Gõ số, dấu chấm tự thêm. Để trống nếu khách đưa vừa đủ</span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] text-slate-500">Gợi ý nhanh:</span>
            {cashSuggestions(cashPart).map((v) => (
              <Button key={v} onClick={() => onGivenText(v.toLocaleString('vi-VN'))} className="min-h-9 font-semibold tabular md:min-h-9">
                {v === cashPart ? `Vừa đủ ${dong(v)}` : dong(v)}
              </Button>
            ))}
          </div>
          {givenError && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">
              {givenError}
            </p>
          )}
          {!givenError && change.kind === 'ok' && (
            <p className="flex items-baseline justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-700">
              <span className="text-sm font-semibold">Tiền thối lại cho khách</span>
              <span className="text-xl font-bold tabular">{dong(change.change)}</span>
            </p>
          )}
          {change.kind === 'short' && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 tabular">
              Khách đưa còn thiếu {dong(change.missing)}
            </p>
          )}
        </div>
      )}

      {bankAmount > 0 && (
        <>
          <PaymentVietQr qr={mixedError ? null : (qr ?? null)} />
          <p className="mt-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-sm text-blue-900">
            {qr && !mixedError ? 'Cho khách quét mã này, ' : 'Cho khách quét mã QR của quán, '}
            <b className="font-bold">nghe loa báo tiền về đủ {dong(bankAmount)}</b> rồi mới bấm xác nhận.
          </p>
        </>
      )}
    </>
  )
}
