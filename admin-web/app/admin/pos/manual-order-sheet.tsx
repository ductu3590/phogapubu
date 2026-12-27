'use client'

import { useMemo, useRef, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import type { PosManualItem } from '@/lib/actions/pos-order'
import { createCartRequest, mergeDraftLine } from '@/lib/order-draft'
import { normalizeTableSearch } from '@/lib/pos-floor-grid'
import {
  draftToItems,
  isDraftLineAvailable,
  preorderSheetAction,
  type PreorderDraftLine,
  type PreorderSheetAction,
} from '@/lib/reservation-preorder-draft'
import { Button, IconButton } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/feedback'
import { Field, Input, Textarea } from '@/components/ui/field'
import { cn } from '@/lib/utils'
import ConfirmDialog from './confirm-dialog'

export type PosTopping = { id: string; name: string; price: number }
// price = giá SAU giảm giá món/danh mục (mig 115, tính ở page.tsx); originalPrice = giá gốc nếu đang giảm.
// Giá lựa chọn là giá TUYỆT ĐỐI, thay giá món (mig 042) — không cộng vào giá món.
export type PosVariant = { id: string; name: string; price: number; originalPrice?: number | null }
export type PosMenuItem = {
  id: string
  name: string
  price: number
  originalPrice?: number | null
  discountBadge?: string | null
  toppings: PosTopping[]
  variants: PosVariant[]
  hasVariantGroup: boolean
}
export type PosMenuCategory = { id: string; name: string; items: PosMenuItem[] }

type DraftLine = PreorderDraftLine
type SaveResult = { ok: true } | { ok: false; error: string }

/** Chế độ "Chọn món" cho đặt bàn chưa đến: nạp sẵn món đang có, lưu TOÀN BỘ giỏ. */
export type PreorderMode = {
  initialLines: PreorderDraftLine[]
  initialNote: string
  onSave: (items: PosManualItem[], note: string, clientRequestId: string) => Promise<SaveResult>
  onClear: (clientRequestId: string) => Promise<SaveResult>
}

const dong = (n: number) => `${n.toLocaleString('vi-VN')}đ`

// Giá đang giảm: giá giảm + giá gốc gạch.
function PriceText({ price, originalPrice, className }: { price: number; originalPrice?: number | null; className?: string }) {
  return (
    <span className={cn('tabular', className)}>
      {dong(price)}
      {originalPrice != null && originalPrice > price && <s className="ml-1 text-muted/70">{dong(originalPrice)}</s>}
    </span>
  )
}

function Stepper({ value, onMinus, onPlus, label }: { value: number; onMinus: () => void; onPlus: () => void; label: string }) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label={`Số lượng ${label}`}>
      <IconButton icon={<Minus />} label={`Bớt ${label}`} onClick={onMinus} className="size-9 border border-border-strong md:size-9" />
      <span className="w-7 text-center text-sm font-semibold tabular">{value}</span>
      <IconButton icon={<Plus />} label={`Thêm ${label}`} onClick={onPlus} className="size-9 border border-border-strong md:size-9" />
    </div>
  )
}

export default function ManualOrderSheet({
  tableNumber,
  title,
  notice,
  categories,
  busy,
  onClose,
  onSubmit,
  preorder,
}: {
  tableNumber: string
  /** Mặc định "Thêm món tay · <bàn>"; Khách lẻ đổi thành "Khách lẻ · <bàn>". */
  title?: string
  /** Dòng nhắc vàng dưới tiêu đề (vd bàn có khách đặt sắp tới). Không truyền = không hiện. */
  notice?: string | null
  categories: PosMenuCategory[]
  busy: boolean
  onClose: () => void
} & (
  | { preorder?: undefined; onSubmit: (items: PosManualItem[], clientRequestId: string, print: boolean) => Promise<boolean> }
  | { preorder: PreorderMode; onSubmit?: undefined }
)) {
  const [activeCategory, setActiveCategory] = useState(categories[0]?.id ?? '')
  const [query, setQuery] = useState('')
  const [lines, setLines] = useState<DraftLine[]>(preorder?.initialLines ?? [])
  const [note, setNote] = useState(preorder?.initialNote ?? '')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmingClear, setConfirmingClear] = useState(false)
  const [selected, setSelected] = useState<PosMenuItem | null>(null)
  const [cart] = useState(() => createCartRequest())
  // Nút đang gửi (để chỉ nút đó quay). Ref chặn bấm đúp trước khi `busy` kịp về.
  const [pressed, setPressed] = useState<'silent' | 'print' | null>(null)
  const submitting = useRef(false)

  const visibleItems = useMemo(() => {
    const keyword = normalizeTableSearch(query) // gõ không dấu vẫn ra món
    if (keyword) {
      return categories.flatMap((category) => category.items).filter((item) =>
        normalizeTableSearch(item.name).includes(keyword),
      )
    }
    return categories.find((category) => category.id === activeCategory)?.items ?? []
  }, [activeCategory, categories, query])

  const total = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)
  const working = busy || saving
  const unavailable = preorder ? lines.filter((line) => !isDraftLineAvailable(line, categories)) : []
  const action = preorder
    ? preorderSheetAction({ hadItems: preorder.initialLines.length > 0, lineCount: lines.length, unavailableCount: unavailable.length, dirty })
    : null

  // Giỏ đổi thì đổi mã thao tác; giỏ giữ nguyên (gửi lại sau lỗi mạng) thì dùng lại mã cũ.
  const cartChanged = () => {
    cart.changed()
    setDirty(true)
    setError(null)
  }

  const addLine = (line: DraftLine) => {
    setLines((previous) => mergeDraftLine(previous, line, preorder ? 99 : undefined))
    cartChanged()
  }

  const addSimple = (item: PosMenuItem) => addLine({
    lineId: crypto.randomUUID(),
    menu_item_id: item.id,
    name: item.name,
    quantity: 1,
    unitPrice: item.price,
    topping_ids: [],
    variant_id: null,
    note: null,
  })

  const changeQuantity = (lineId: string, delta: number) => {
    setLines((previous) =>
      previous
        .map((line) => (line.lineId === lineId ? { ...line, quantity: preorder ? Math.min(99, line.quantity + delta) : line.quantity + delta } : line))
        .filter((line) => line.quantity > 0),
    )
    cartChanged()
  }

  const submit = async (print: boolean) => {
    if (!onSubmit || lines.length === 0 || busy || submitting.current) return
    submitting.current = true
    setPressed(print ? 'print' : 'silent')
    try {
      const ok = await onSubmit(draftToItems(lines), cart.id(), print)
      if (ok) onClose()
    } finally {
      submitting.current = false
      setPressed(null)
    }
  }

  const runPreorder = async (run: (mode: PreorderMode, id: string) => Promise<SaveResult>) => {
    if (!preorder || working) return
    setSaving(true)
    setError(null)
    try {
      const result = await run(preorder, cart.id())
      if (result.ok) onClose()
      else setError(result.error)
    } catch {
      setError('Lỗi kết nối. Kiểm tra mạng rồi bấm lại.')
    } finally {
      setSaving(false)
      setConfirmingClear(false)
    }
  }

  return (
    <>
      <Dialog
        open
        // Đang có món nháp thì không đóng khi bấm ra ngoài — mất giỏ nháp là mất công gõ lại.
        dismissible={!working && (preorder ? !dirty : lines.length === 0)}
        onClose={() => { if (!working) onClose() }}
        title={title ?? `Thêm món tay · ${tableNumber}`}
        description={preorder
          ? 'Món tính vào bill khi khách đến. Chưa in bếp cho tới khi bấm Duyệt & in.'
          : 'Món thêm thẳng vào bill. Chọn có in phiếu bếp hay không ở nút bên dưới.'}
        className="max-w-2xl sm:max-w-2xl"
        footer={action ? (
          <PreorderSheetFooter
            total={total}
            error={error}
            unavailableNames={unavailable.map((line) => line.name)}
            action={action}
            busy={working}
            onPress={() => {
              if (action.kind === 'clear') setConfirmingClear(true)
              else void runPreorder((mode, id) => mode.onSave(draftToItems(lines), note, id))
            }}
          />
        ) : (
          <div className="flex w-full flex-col gap-3">
            <div className="flex items-baseline justify-between text-sm">
              <span className="text-muted">Tạm tính</span>
              <b className="text-lg font-semibold tabular">{dong(total)}</b>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button size="touch" isLoading={pressed === 'silent'} onClick={() => void submit(false)} disabled={lines.length === 0 || (busy && pressed !== 'silent')} className="sm:flex-1">
                Thêm, không in
              </Button>
              <Button variant="primary" size="touch" isLoading={pressed === 'print'} onClick={() => void submit(true)} disabled={lines.length === 0 || (busy && pressed !== 'print')} className="sm:flex-1">
                Thêm &amp; in phiếu bếp
              </Button>
            </div>
          </div>
        )}
      >
        {notice ? (
          <p role="note" className="mb-3 rounded-lg bg-warning-bg px-3 py-2 text-sm font-medium text-warning">{notice}</p>
        ) : null}
        <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm món..." aria-label="Tìm món" type="search" />
        {!query && (
          <div className="mt-3 flex gap-1 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Danh mục">
            {categories.map((category) => (
              <button
                key={category.id}
                type="button"
                role="tab"
                aria-selected={activeCategory === category.id}
                onClick={() => setActiveCategory(category.id)}
                className={cn(
                  'h-9 shrink-0 cursor-pointer rounded-lg px-3 text-sm font-medium whitespace-nowrap transition-colors',
                  activeCategory === category.id ? 'bg-primary-light text-primary' : 'text-foreground/70 hover:bg-foreground/5 hover:text-foreground',
                )}
              >
                {category.name}
              </button>
            ))}
          </div>
        )}

        {visibleItems.length === 0 ? (
          <EmptyState>{query ? 'Không có món nào khớp từ khoá này.' : 'Danh mục này chưa có món đang bán.'}</EmptyState>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {visibleItems.map((item) => {
              const soldOut = item.hasVariantGroup && item.variants.length === 0
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.hasVariantGroup || item.toppings.length > 0) setSelected(item)
                    else addSimple(item)
                  }}
                  disabled={soldOut}
                  className="cursor-pointer rounded-xl border border-border-strong bg-surface p-3 text-left text-sm transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="block font-medium text-foreground">{item.name}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-1 text-[13px] text-muted">
                    <PriceText price={item.price} originalPrice={item.originalPrice} />
                    {item.discountBadge && <span className="rounded bg-primary-light px-1 text-[11px] font-semibold text-primary">{item.discountBadge}</span>}
                  </span>
                  {soldOut && <span className="mt-1 block text-[13px] text-critical">Tạm hết lựa chọn</span>}
                </button>
              )
            })}
          </div>
        )}

        {lines.length > 0 && (
          <div className="mt-5 border-t border-border pt-3">
            <p className="text-sm font-semibold text-foreground">{preorder ? 'Món đặt trước' : 'Món bổ sung'}</p>
            <ul className="mt-2 divide-y divide-border">
              {lines.map((line) => (
                <li key={line.lineId} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{line.name}</p>
                    {line.toppingNames?.length ? <p className="text-[13px] text-muted">+ {line.toppingNames.join(', ')}</p> : null}
                    {preorder && line.note ? <p className="text-[13px] text-muted">Ghi chú: {line.note}</p> : null}
                    <p className="text-[13px] text-muted tabular">{dong(line.unitPrice)} / phần</p>
                    {unavailable.includes(line) && <p className="text-[13px] font-semibold text-critical">Tạm hết</p>}
                  </div>
                  {unavailable.includes(line) ? (
                    <Button onClick={() => changeQuantity(line.lineId, -line.quantity)} disabled={working} className="shrink-0 text-danger">Bỏ dòng</Button>
                  ) : (
                    <Stepper value={line.quantity} label={line.name} onMinus={() => changeQuantity(line.lineId, -1)} onPlus={() => changeQuantity(line.lineId, 1)} />
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {preorder && (
          <div className="mt-4">
            <Field label="Ghi chú chung" htmlFor="preorder-note">
              <Textarea id="preorder-note" rows={2} maxLength={1000} value={note} disabled={working} onChange={(event) => { setNote(event.target.value); cartChanged() }} />
            </Field>
          </div>
        )}
      </Dialog>

      {confirmingClear && (
        <ConfirmDialog
          open
          title="Bỏ hết món đặt trước?"
          description="Đặt bàn vẫn giữ, chỉ bỏ các món đã chọn. Nếu đã in phiếu thì cần báo bếp và đối soát."
          confirmLabel="Bỏ hết món"
          tone="danger"
          busy={saving}
          onCancel={() => setConfirmingClear(false)}
          onConfirm={() => void runPreorder((mode, id) => mode.onClear(id))}
        />
      )}

      {selected && (
        <ItemOptions
          item={selected}
          onClose={() => setSelected(null)}
          onAdd={(line) => {
            addLine(line)
            setSelected(null)
          }}
        />
      )}
    </>
  )
}

export function PreorderSheetFooter({ total, error, unavailableNames, action, busy, onPress }: {
  total: number
  error: string | null
  unavailableNames: string[]
  action: PreorderSheetAction
  busy: boolean
  onPress: () => void
}) {
  return (
    <div className="flex w-full flex-col gap-3">
      {error && <p role="alert" className="rounded-lg border border-critical-border bg-critical-bg px-3 py-2 text-sm text-critical">{error}</p>}
      {unavailableNames.length > 0 && (
        <p role="alert" className="rounded-lg bg-warning-bg px-3 py-2 text-sm font-medium text-warning">
          Tạm hết: {unavailableNames.join(', ')}. Bỏ dòng này rồi mới lưu được.
        </p>
      )}
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-muted">Tạm tính</span>
        <b className="text-lg font-semibold tabular">{dong(total)}</b>
      </div>
      <Button variant={action.kind === 'clear' ? 'danger' : 'primary'} size="touch" isLoading={busy} disabled={action.disabled} onClick={onPress} className="w-full">
        {action.label}
      </Button>
    </div>
  )
}

function ItemOptions({ item, onClose, onAdd }: { item: PosMenuItem; onClose: () => void; onAdd: (line: DraftLine) => void }) {
  const [variantId, setVariantId] = useState(item.variants[0]?.id ?? '')
  const [toppingIds, setToppingIds] = useState<string[]>([])
  const [quantity, setQuantity] = useState(1)
  const variant = item.variants.find((option) => option.id === variantId) ?? null
  const selectedToppings = item.toppings.filter((topping) => toppingIds.includes(topping.id))
  // Giá lựa chọn là giá tuyệt đối (mig 042, add_order_line vá ở mig 115) — THAY giá món, không cộng.
  const price = (variant ? variant.price : item.price) + selectedToppings.reduce((sum, topping) => sum + topping.price, 0)

  const toggleTopping = (id: string) => setToppingIds((previous) => previous.includes(id) ? previous.filter((value) => value !== id) : [...previous, id])

  return (
    <Dialog
      open
      onClose={onClose}
      title={item.name}
      footer={
        <Button
          variant="primary"
          size="touch"
          className="w-full"
          disabled={item.hasVariantGroup && !variant}
          onClick={() => onAdd({ lineId: crypto.randomUUID(), menu_item_id: item.id, name: item.name + (variant ? ` (${variant.name})` : ''), quantity, unitPrice: price, variant_id: variant?.id ?? null, topping_ids: toppingIds, toppingNames: selectedToppings.map((topping) => topping.name), note: null })}
        >
          Thêm · {dong(price * quantity)}
        </Button>
      }
    >
      {item.hasVariantGroup && <>
        <p className="text-sm font-medium text-foreground">Chọn loại</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {item.variants.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={variantId === option.id}
              onClick={() => setVariantId(option.id)}
              className={cn(
                'cursor-pointer rounded-lg border p-2.5 text-left text-sm transition-colors',
                variantId === option.id ? 'border-primary bg-primary-light' : 'border-border-strong hover:bg-surface-hover',
              )}
            >
              <span className="font-medium text-foreground">{option.name}</span>
              <PriceText price={option.price} originalPrice={option.originalPrice} className="block text-[13px] text-muted" />
            </button>
          ))}
        </div>
      </>}
      {item.toppings.length > 0 && <>
        <p className={cn('text-sm font-medium text-foreground', item.hasVariantGroup && 'mt-4')}>Topping</p>
        <div className="mt-2 divide-y divide-border">
          {item.toppings.map((topping) => (
            <label key={topping.id} className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm">
              <span className="flex items-center gap-2">
                <input type="checkbox" checked={toppingIds.includes(topping.id)} onChange={() => toggleTopping(topping.id)} className="size-4 accent-[var(--primary)]" />
                {topping.name}
              </span>
              <span className="text-[13px] text-muted tabular">+{dong(topping.price)}</span>
            </label>
          ))}
        </div>
      </>}
      <div className="mt-5 flex items-center justify-between">
        <span className="text-sm text-muted">Số lượng</span>
        <Stepper value={quantity} label={item.name} onMinus={() => setQuantity((value) => Math.max(1, value - 1))} onPlus={() => setQuantity((value) => value + 1)} />
      </div>
    </Dialog>
  )
}
