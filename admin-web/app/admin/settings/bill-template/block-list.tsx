'use client'

import { useState, type ReactNode } from 'react'
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, ChevronDown, ChevronUp, Eye, EyeOff, GripVertical } from 'lucide-react'
import { IconButton } from '@/components/ui/button'
import { Select, Textarea } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'
import { BILL_FOOTER_MAX, moveBlock, type BillAlign, type BillBlock, type BillSize, type BillTemplate, type BlockId } from '@/lib/bill-template'
import { cn } from '@/lib/utils'

const TEN: Record<BlockId, string> = {
  store_name: 'Tên quán',
  address: 'Địa chỉ',
  phone: 'Số điện thoại',
  title: 'Chữ HOÁ ĐƠN',
  printed_at: 'Giờ in',
  core: 'Bàn, món, tổng tiền',
  qr: 'QR chuyển khoản',
  footer: 'Lời cuối',
}
const SIZES: { value: BillSize; label: string }[] = [
  { value: 'sm', label: 'Nhỏ' },
  { value: 'md', label: 'Vừa' },
  { value: 'lg', label: 'Lớn' },
  { value: 'xl', label: 'Rất lớn' },
]
const ALIGNS: { value: BillAlign; label: string; icon: ReactNode }[] = [
  { value: 'left', label: 'Căn trái', icon: <AlignLeft /> },
  { value: 'center', label: 'Căn giữa', icon: <AlignCenter /> },
  { value: 'right', label: 'Căn phải', icon: <AlignRight /> },
  { value: 'spread', label: 'Căn hai bên', icon: <AlignJustify /> },
]
// Màn POS là màn chạm nhưng rộng hơn 768px: giữ 44px ở mọi cỡ màn, không co về 40px như chuột.
const CHAM = 'md:size-11'

/** Danh sách dòng của hoá đơn. Đổi thứ tự bằng kéo tay nắm (chuột) hoặc nút lên / xuống (màn chạm). */
export default function BlockList({ template, missing, onChange }: {
  template: BillTemplate
  /** Dòng quán chưa có nội dung (địa chỉ, SĐT). */
  missing: readonly BlockId[]
  onChange: (next: BillTemplate) => void
}) {
  const [dragged, setDragged] = useState<BlockId | null>(null)
  const { blocks, core } = template
  const patch = (id: BlockId, change: Partial<BillBlock>) =>
    onChange({ ...template, blocks: blocks.map((b) => (b.id === id ? { ...b, ...change } : b)) })
  const patchCore = (change: Partial<BillTemplate['core']>) => onChange({ ...template, core: { ...core, ...change } })

  return (
    <ul className="space-y-2">
      {blocks.map((b, i) => {
        const ten = TEN[b.id]
        const coChu = b.id !== 'core' && b.id !== 'qr'
        return (
          <li
            key={b.id}
            onDragOver={(e) => { if (dragged) e.preventDefault() }}
            onDrop={(e) => {
              if (!dragged) return
              e.preventDefault()
              onChange(moveBlock(template, dragged, i))
              setDragged(null)
            }}
            className={cn('rounded-xl border border-border bg-surface p-2', dragged === b.id && 'opacity-60')}
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {/* Chỉ tay nắm kéo được, không phải cả dòng: kéo chuột trong ô lời cuối là để chọn chữ. */}
              <span
                draggable
                onDragStart={(e) => {
                  // fieldset đang khoá (đang lưu) chỉ chặn nút và ô nhập, không chặn kéo.
                  if (e.currentTarget.closest('fieldset:disabled')) { e.preventDefault(); return }
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', ten)
                  const dong = e.currentTarget.closest('li')
                  if (dong) e.dataTransfer.setDragImage(dong, 16, 24)
                  setDragged(b.id)
                }}
                onDragEnd={() => setDragged(null)}
                title="Kéo để đổi thứ tự"
                className="hidden cursor-grab p-1 text-muted/60 hover:text-foreground sm:block"
              >
                <GripVertical className="size-5" aria-hidden />
              </span>
              <span className="flex">
                <IconButton icon={<ChevronUp />} label={`Đưa ${ten} lên`} className={CHAM} disabled={i === 0} onClick={() => onChange(moveBlock(template, b.id, i - 1))} />
                <IconButton icon={<ChevronDown />} label={`Đưa ${ten} xuống`} className={CHAM} disabled={i === blocks.length - 1} onClick={() => onChange(moveBlock(template, b.id, i + 1))} />
              </span>
              <span className={cn('min-w-32 flex-1 text-sm font-medium', b.show ? 'text-foreground' : 'text-muted line-through')}>{ten}</span>
              {b.id !== 'store_name' && b.id !== 'core' && (
                <IconButton icon={b.show ? <Eye /> : <EyeOff />} label={`${b.show ? 'Ẩn' : 'Hiện'} ${ten}`} className={CHAM} onClick={() => patch(b.id, { show: !b.show })} />
              )}
              {coChu && (
                <span className="flex flex-wrap items-center gap-1">
                  <SizeSelect ten={ten} value={b.size} onChange={(size) => patch(b.id, { size })} />
                  <Toggle icon={<Bold />} label={`Chữ đậm ${ten}`} on={b.bold} onClick={() => patch(b.id, { bold: !b.bold })} />
                  <span className="flex">
                    {ALIGNS.filter((a) => a.value !== 'spread' || b.id === 'printed_at').map((a) => (
                      <Toggle key={a.value} icon={a.icon} label={`${a.label} ${ten}`} on={b.align === a.value} onClick={() => patch(b.id, { align: a.value })} />
                    ))}
                  </span>
                </span>
              )}
            </div>

            {missing.includes(b.id) && <Note>Quán chưa nhập nên hoá đơn thật không có dòng này. Nhập ở Cài đặt chung.</Note>}
            {b.id === 'qr' && <Note>Chỉ in khi bill chưa thu và quán đã khai tài khoản nhận tiền. Phiếu in thử không có QR.</Note>}
            {b.id === 'core' && (
              <>
                <Note>Luôn in và luôn đi liền nhau.</Note>
                <div className="mt-1 flex flex-wrap items-center gap-x-6 gap-y-2 px-2 pb-1">
                  <CoreItem ten="Bàn">
                    <SizeSelect ten="Bàn" value={core.table.size} onChange={(size) => patchCore({ table: { ...core.table, size } })} />
                    <Toggle icon={<Bold />} label="Chữ đậm Bàn" on={core.table.bold} onClick={() => patchCore({ table: { ...core.table, bold: !core.table.bold } })} />
                  </CoreItem>
                  <CoreItem ten="Món"><SizeSelect ten="Món" value={core.itemSize} onChange={(itemSize) => patchCore({ itemSize })} /></CoreItem>
                  <CoreItem ten="Tổng tiền"><SizeSelect ten="Tổng tiền" value={core.totalSize} onChange={(totalSize) => patchCore({ totalSize })} /></CoreItem>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                    <Switch checked={core.table.showTime} onChange={(e) => patchCore({ table: { ...core.table, showTime: e.target.checked } })} />
                    Hiện giờ vào và thời gian ngồi
                  </label>
                </div>
              </>
            )}
            {b.id === 'footer' && <FooterInput value={b.text ?? ''} onChange={(text) => patch(b.id, { text })} />}
          </li>
        )
      })}
    </ul>
  )
}

function Note({ children }: { children: ReactNode }) {
  return <p className="px-2 pb-1 text-[13px] text-muted">{children}</p>
}

function CoreItem({ ten, children }: { ten: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1">
      <span className="mr-1 text-sm">{ten}</span>
      {children}
    </span>
  )
}

function SizeSelect({ ten, value, onChange }: { ten: string; value: BillSize; onChange: (v: BillSize) => void }) {
  return (
    <span className="w-28">
      <Select aria-label={`Cỡ chữ ${ten}`} className="md:h-11" value={value} onChange={(e) => onChange(e.target.value as BillSize)}>
        {SIZES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
      </Select>
    </span>
  )
}

function Toggle({ icon, label, on, onClick }: { icon: ReactNode; label: string; on: boolean; onClick: () => void }) {
  return <IconButton icon={icon} label={label} aria-pressed={on} onClick={onClick} className={cn(CHAM, on && 'bg-primary-light text-primary hover:bg-primary-light hover:text-primary')} />
}

function FooterInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  // Đếm theo ký tự thật như máy chủ (parseBillTemplate, char_length), không theo maxLength của trình duyệt.
  const chars = Array.from(value)
  return (
    <div className="px-2 pt-1 pb-1">
      <Textarea
        aria-label="Nội dung lời cuối"
        rows={2}
        className="min-h-0"
        value={value}
        onChange={(e) => onChange(Array.from(e.target.value).slice(0, BILL_FOOTER_MAX).join(''))}
      />
      <p className="mt-1 flex justify-between gap-3 text-[13px] text-muted">
        <span>{value.trim() === '' && 'Để trống thì in câu gốc. Không muốn in thì bấm nút ẩn.'}</span>
        <span className="tabular">{chars.length}/{BILL_FOOTER_MAX}</span>
      </p>
    </div>
  )
}
