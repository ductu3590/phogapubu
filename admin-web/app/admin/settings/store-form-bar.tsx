import { Button } from '@/components/ui/button'

/** Thanh Lưu dính đáy vùng cuộn: form dài, không bắt kéo xuống cuối mới lưu được. Đáy âm = đúng phần đệm của vùng cuộn (settings-layout.tsx), không thì chữ lòi ra bên dưới thanh. */
export default function StoreFormBar({ dirty, saving, saved, error }: { dirty: boolean; saving: boolean; saved: boolean; error: string }) {
  return (
    <div className="sticky -bottom-4 z-10 -mx-4 mt-6 flex flex-wrap items-center gap-3 border-t border-border bg-surface px-4 py-3 sm:-mx-6 sm:px-6 md:-bottom-6">
      <Button type="submit" variant="primary" disabled={!dirty || saving} isLoading={saving}>Lưu</Button>
      {error
        ? <p role="alert" className="text-sm text-danger">{error}</p>
        : <p role="status" className="text-sm text-muted">{saved && !dirty ? 'Đã lưu' : dirty && !saving ? 'Có thay đổi chưa lưu' : ''}</p>}
    </div>
  )
}
