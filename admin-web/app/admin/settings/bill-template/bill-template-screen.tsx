import { ErrorState } from '@/components/ui/feedback'
import { requireAdminPageOrRedirect } from '@/lib/auth/operator'
import { parseBillTemplate } from '@/lib/bill-template'
import { parsePrintSettings } from '@/lib/print/print-settings'
import { createClient } from '@/lib/supabase/server'
import TemplateEditor, { type PrintTest } from './template-editor'

// Màn "Mẫu hoá đơn", mở từ Cài đặt → In ấn ngay trong hộp Cài đặt (inModal), hoặc là trang riêng khi mở thẳng địa chỉ.
// Chỉ chủ quán.
// KHÔNG đọc mẫu bằng loadBillTemplate: hàm đó sinh ra để in, đọc hỏng thì lặng lẽ trả mẫu gốc. Ở đây mà bày mẫu gốc như
// mẫu đã lưu thì chủ quán bấm Lưu là đè mất mẫu thật → đọc hỏng phải báo lỗi.
export default async function BillTemplateScreen({ inModal = false }: { inModal?: boolean }) {
  const { storeId } = await requireAdminPageOrRedirect('owner')
  const supabase = await createClient()
  const [store, layout, printSettings] = await Promise.all([
    supabase.from('stores').select('name, address, phone').eq('id', storeId).single(),
    supabase.from('store_bill_templates').select('layout').eq('store_id', storeId).maybeSingle(),
    // Lỗi thì coi như in bằng trình duyệt, giống khối In ấn ở Cài đặt.
    Promise.resolve(supabase.rpc('get_print_settings', { p_store_id: storeId }))
      .then(({ data, error }) => (error ? null : parsePrintSettings(data)))
      .catch(() => null),
  ])

  const loi = store.error ?? layout.error
  if (loi || !store.data) {
    console.error(`[bill-template ${storeId}] không mở được trang chỉnh mẫu:`, loi?.message)
    return <ErrorState title="Không mở được mẫu hoá đơn" reason="Mẫu đã lưu vẫn còn nguyên. Tải lại trang để thử lại." />
  }

  const quay = printSettings?.stations.find((s) => s.is_pos)
  const printTest: PrintTest = printSettings?.mode === 'agent'
    ? { mode: 'agent', stationId: quay?.printer_name ? quay.id : null }
    : { mode: 'browser' }

  const editor = (
    <TemplateEditor
      store={{
        name: store.data.name as string | null,
        address: store.data.address as string | null,
        phone: store.data.phone as string | null,
      }}
      now={new Date().toISOString()}
      initial={parseBillTemplate(layout.data?.layout)}
      printTest={printTest}
      inModal={inModal}
    />
  )
  // Trong hộp: cao đúng bằng thân hộp để thanh nút Lưu và hình xem trước đứng yên, chỉ danh sách dòng cuộn.
  return inModal ? <div className="flex h-full min-h-0 flex-col">{editor}</div> : editor
}
