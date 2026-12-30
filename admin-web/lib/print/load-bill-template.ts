import type { SupabaseClient } from '@supabase/supabase-js'
import { parseBillTemplate, type BillTemplate } from '@/lib/bill-template'

// Mẫu hoá đơn của quán cho các đường in. KHÔNG BAO GIỜ ném và không chờ quá lâu: đọc mẫu hỏng (mạng chậm, DB chưa
// có bảng của mig 169) thì vẫn phải in được hoá đơn, bằng mẫu gốc.
export const BILL_TEMPLATE_TIMEOUT_MS = 1500

export async function loadBillTemplate(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: SupabaseClient<any>,
  storeId: string,
): Promise<BillTemplate> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    // Bọc trong async để client ném ngay cũng thành promise lỗi. Promise.race vẫn nghe promise thua cuộc nên lỗi
    // đến sau khi đã quá giờ không thành unhandled rejection.
    const doc = (async () => {
      const { data, error } = await client.from('store_bill_templates').select('layout').eq('store_id', storeId).maybeSingle()
      if (error) throw new Error(error.message)
      return data as { layout: unknown } | null
    })()
    const quaGio = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`quá ${BILL_TEMPLATE_TIMEOUT_MS}ms`)), BILL_TEMPLATE_TIMEOUT_MS)
    })
    const row = await Promise.race([doc, quaGio])
    return parseBillTemplate(row?.layout)
  } catch (e) {
    console.error(`[bill-template ${storeId}] không đọc được mẫu hoá đơn, in mẫu gốc:`, e instanceof Error ? e.message : e)
    return parseBillTemplate(null)
  } finally {
    clearTimeout(timer)
  }
}
