'use client'

import { ArrowLeft } from 'lucide-react'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import ConfirmDialog from '@/app/admin/pos/confirm-dialog'
import PrintBill from '@/app/print/bill/print-bill'
import { Button } from '@/components/ui/button'
import { getButtonClasses } from '@/components/ui/button-classes'
import { saveBillTemplate } from '@/lib/actions/bill-template'
import { enqueueTestPrint } from '@/lib/actions/print-settings'
import { parseBillTemplate, type BillTemplate, type BlockId } from '@/lib/bill-template'
import { buildPreviewBill } from '@/lib/print/preview-bill'
import { cleanStoreText } from '@/lib/print/store-lines'
import BlockList from './block-list'
import { useLeaveGuard } from '../use-leave-guard'

type StoreInfo = { name: string | null; address: string | null; phone: string | null }
/** stationId = trạm Quầy; null = Quầy chưa chọn máy in nên chưa in thử được. */
export type PrintTest = { mode: 'browser' } | { mode: 'agent'; stationId: string | null }
type Busy = 'save' | 'reset' | 'test' | null
/** inModal = đang nằm trong hộp Cài đặt (không phải trang riêng). */
type Shared = { store: StoreInfo; now: string; printTest: PrintTest; inModal?: boolean }

const GOC = parseBillTemplate(null)
// parseBillTemplate luôn trả cùng thứ tự khoá, trang chỉ thay giá trị → so bằng chuỗi là đủ.
const giong = (a: BillTemplate, b: BillTemplate) => JSON.stringify(a) === JSON.stringify(b)
// Cao 44px ở mọi cỡ màn: màn POS là màn chạm.
const NUT = 'md:min-h-11'

export default function TemplateEditor({ initial, ...shared }: Shared & { initial: BillTemplate }) {
  const [saved, setSaved] = useState(initial)
  const [draft, setDraft] = useState(initial)
  const [busy, setBusy] = useState<Busy>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [askReset, setAskReset] = useState(false)
  const dirty = !giong(draft, saved)

  // Máy chủ trả mẫu mới (vừa lưu xong, hoặc máy khác đã sửa): nhận làm bản đã lưu; đang sửa dở thì giữ nguyên bản đang sửa.
  const [prev, setPrev] = useState(initial)
  if (!giong(prev, initial)) {
    setPrev(initial)
    setSaved(initial)
    if (!dirty) setDraft(initial)
  }

  const guard = useLeaveGuard(dirty)

  const run = async (kind: Exclude<Busy, null>, fn: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string, after?: () => void) => {
    setBusy(kind)
    setNotice(null)
    setError(null)
    try {
      const res = await fn()
      if (!res.ok) { setError(res.error); return }
      after?.()
      setNotice(done)
    } catch {
      // Đứt mạng: server action ném ở trình duyệt.
      setError('Không gửi được. Kiểm tra mạng rồi thử lại.')
    } finally {
      setBusy(null)
      setAskReset(false)
    }
  }
  const write = (kind: 'save' | 'reset', template: BillTemplate | null, done: string) =>
    run(kind, () => saveBillTemplate(template), done, () => {
      // Đúng bản máy chủ giữ sau khi làm sạch (vd. lời cuối để trống thành câu gốc).
      const next = parseBillTemplate(template)
      setSaved(next)
      setDraft(next)
    })

  return (
    <>
      <TemplateEditorView
        {...shared}
        draft={draft}
        dirty={dirty}
        canReset={!giong(draft, GOC) || !giong(saved, GOC)}
        busy={busy}
        notice={notice}
        error={error}
        onChange={(next) => { setDraft(next); setNotice(null); setError(null) }}
        onSave={() => void write('save', draft, 'Đã lưu mẫu hoá đơn.')}
        onReset={() => setAskReset(true)}
        onTest={(stationId) => void run('test', () => enqueueTestPrint(stationId), 'Đã gửi phiếu in thử tới trạm Quầy.')}
      />
      <ConfirmDialog
        open={askReset}
        busy={busy === 'reset'}
        tone="danger"
        title="Về mẫu gốc?"
        description="Mọi chỉnh sửa trên mẫu hoá đơn của quán sẽ bị xoá."
        confirmLabel="Về mẫu gốc"
        onCancel={() => setAskReset(false)}
        onConfirm={() => void write('reset', null, 'Đã về mẫu gốc.')}
      />
      <ConfirmDialog
        open={guard.asking}
        busy={false}
        tone="danger"
        title="Thoát khi chưa lưu?"
        description="Thay đổi trên mẫu hoá đơn sẽ mất."
        confirmLabel="Thoát, không lưu"
        onCancel={guard.stay}
        // Bỏ bản đang sửa: có mục (Món, Hoá đơn…) mở thành hộp đè lên, trang này vẫn còn ở dưới.
        onConfirm={() => { setDraft(saved); guard.leave() }}
      />
    </>
  )
}

/** Phần nhìn, không giữ trạng thái: bên trái chỉnh, bên phải xem trước (màn hẹp thì xem trước xuống dưới). */
export function TemplateEditorView({ store, now, printTest, inModal = false, draft, dirty, canReset, busy, notice, error, onChange, onSave, onReset, onTest }: Shared & {
  draft: BillTemplate
  dirty: boolean
  canReset: boolean
  busy: Busy
  notice: string | null
  error: string | null
  onChange: (next: BillTemplate) => void
  onSave: () => void
  onReset: () => void
  onTest: (stationId: string) => void
}) {
  const { bill, qr } = useMemo(() => buildPreviewBill(store, new Date(now)), [store, now])
  const missing: BlockId[] = [
    ...(cleanStoreText(store.address) ? [] : ['address' as const]),
    ...(cleanStoreText(store.phone) ? [] : ['phone' as const]),
  ]
  // Trong hộp: quay lại nội dung Cài đặt ngay trong hộp đó. Trang riêng thì phải tải cứng (thẻ a thường): <Link> sẽ mở hộp
  // Cài đặt đè lên chính trang này, đóng hộp lại rơi về đây.
  const VeCaiDat = inModal ? Link : 'a'
  const stationId = printTest.mode === 'agent' ? printTest.stationId : null
  const chuaIn = dirty
    ? 'Có thay đổi chưa lưu. Lưu xong mới in thử được.'
    : printTest.mode === 'agent' && !stationId ? 'Trạm Quầy chưa chọn máy in nên chưa in thử được.' : null

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-surface px-4 py-3 md:px-6">
        <VeCaiDat href="/admin/settings?muc=in-an" className={getButtonClasses('outline') + ` ${NUT}`}>
          <ArrowLeft className="size-4" aria-hidden />
          Cài đặt
        </VeCaiDat>
        <div className="min-w-0 flex-1 basis-60">
          <h1 className="text-xl font-bold text-foreground">Mẫu hoá đơn</h1>
          <p id="trang-thai-mau" role="status" className="min-h-5 text-sm text-muted">{[notice, chuaIn].filter(Boolean).join(' ')}</p>
          {error && <p role="alert" className="text-sm text-error-text">{error}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className={NUT} disabled={!canReset || busy !== null} onClick={onReset}>Về mẫu gốc</Button>
          {printTest.mode === 'browser' && !chuaIn ? (
            // Thẻ a thường, mở tab mới: trang in tự gọi hộp thoại in (như nút In thử ở Cài đặt).
            <a href="/print/test-slip" target="_blank" rel="noopener" className={getButtonClasses('outline') + ` ${NUT}`}>In thử</a>
          ) : (
            <Button className={NUT} disabled={!!chuaIn || busy !== null} isLoading={busy === 'test'} aria-describedby="trang-thai-mau" onClick={() => stationId && onTest(stationId)}>In thử</Button>
          )}
          <Button variant="primary" className={NUT} disabled={!dirty || busy !== null} isLoading={busy === 'save'} onClick={onSave}>Lưu</Button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto lg:flex lg:overflow-hidden">
        <fieldset disabled={busy !== null} className="min-w-0 p-4 md:p-6 lg:flex-1 lg:overflow-y-auto">
          <legend className="sr-only">Các dòng trên hoá đơn</legend>
          <BlockList template={draft} missing={missing} onChange={onChange} />
          <p className="mt-3 text-[13px] text-muted">Dòng giới thiệu MEVO luôn in ở cuối hoá đơn.</p>
        </fieldset>
        <section aria-label="Xem trước hoá đơn" className="border-t border-border p-4 md:p-6 lg:shrink-0 lg:overflow-y-auto lg:border-t-0 lg:border-l">
          <h2 className="mb-2 text-center text-sm font-medium text-foreground">Xem trước (giấy 80mm)</h2>
          <div className="mx-auto w-[80mm] max-w-full overflow-x-auto border border-border bg-white pt-[3mm] shadow-popover">
            <PrintBill bill={bill} qr={qr} template={draft} autoPrint={false} />
          </div>
        </section>
      </div>
    </div>
  )
}
