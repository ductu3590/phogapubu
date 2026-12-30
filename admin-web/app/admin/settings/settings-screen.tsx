import { requireAdminPageOrRedirect } from '@/lib/auth/operator'
import { loadBusinessDayStart } from '@/lib/actions/bills-report'
import { loadCashShiftRequired } from '@/lib/actions/cash-shift-reads'
import { loadOwnerWorkflowSettings, saveOwnerWorkflowSettings } from '@/lib/actions/workflow-settings'
import { parseBellStyle } from '@/lib/bell-settings'
import { parsePrintSettings } from '@/lib/print/print-settings'
import { createClient } from '@/lib/supabase/server'
import BankAccountSection from './bank-account-section'
import BellSettingsSection from './bell-settings-section'
import BusinessDaySection from './business-day-section'
import CashShiftSetting from './cash-shift-setting'
import PrintSettingsSection from './print-settings-section'
import SettingsLayout from './settings-layout'
import { SETTINGS_SECTIONS, settingsSummaries, type SettingsSectionId } from './settings-sections'
import StoreInfoForm from './store-info-form'
import StoreMiniAppForm from './store-mini-app-form'
import WorkflowSettingsForm from './workflow-settings-form'
import type { ReactNode } from 'react'

const KHUNG = 'rounded-xl border border-border bg-surface p-4 sm:p-6'

// Nội dung Cài đặt chung, dùng cho cả hộp Cài đặt trên POS lẫn trang riêng /admin/settings.
export default async function SettingsScreen() {
  const { storeId } = await requireAdminPageOrRedirect('owner')
  const supabase = await createClient()

  // Cài đặt in (mig 114). RPC lỗi (vd. mig chưa áp) thì null → khối In ấn hiện như trước, không văng trang.
  const printSettingsPromise = Promise.resolve(supabase.rpc('get_print_settings', { p_store_id: storeId }))
    .then(({ data, error }) => (error ? null : parsePrintSettings(data)))
    .catch(() => null)

  const [{ data: store }, workflow, businessDayStart, printSettings, cashShiftRequired] = await Promise.all([
    supabase
      .from('stores')
      .select('name, logo_url, zalo_oa_url, address, google_maps_url, phone, about_text, takeaway_banner_url, wifi_name, wifi_password, delivery_area_note, terms_of_use, bell_style, bank_bin, bank_account_number, bank_account_name')
      .eq('id', storeId)
      .single(),
    loadOwnerWorkflowSettings(),
    loadBusinessDayStart(storeId),
    printSettingsPromise,
    loadCashShiftRequired(storeId),
  ])

  const chu = (v: unknown) => (typeof v === 'string' ? v : '')
  const bell = parseBellStyle(store?.bell_style)
  const bank = {
    bank_bin: (store?.bank_bin as string | null) ?? null,
    bank_account_number: (store?.bank_account_number as string | null) ?? null,
    bank_account_name: (store?.bank_account_name as string | null) ?? null,
  }
  const summaries = settingsSummaries({
    accepting: workflow.isAcceptingOrders,
    servingHours: workflow.servingHours,
    print: printSettings,
    bank,
    businessDayStart,
    cashShiftRequired,
    bell,
  })

  const content: Record<SettingsSectionId, ReactNode> = {
    'nhan-don': <WorkflowSettingsForm key={storeId} initial={workflow} context="owner" onSave={saveOwnerWorkflowSettings} />,
    'thong-tin': (
      <div className={KHUNG}>
        <StoreInfoForm
          name={chu(store?.name)}
          logoUrl={(store?.logo_url as string | null) ?? null}
          zaloOaUrl={chu(store?.zalo_oa_url)}
          address={chu(store?.address)}
          googleMapsUrl={chu(store?.google_maps_url)}
          phone={chu(store?.phone)}
        />
      </div>
    ),
    'mini-app': (
      <div className={KHUNG}>
        <StoreMiniAppForm
          bannerUrl={(store?.takeaway_banner_url as string | null) ?? null}
          wifiName={chu(store?.wifi_name)}
          wifiPassword={chu(store?.wifi_password)}
          deliveryAreaNote={chu(store?.delivery_area_note)}
          aboutText={chu(store?.about_text)}
          termsOfUse={chu(store?.terms_of_use)}
        />
      </div>
    ),
    'in-an': <div className={KHUNG}><PrintSettingsSection storeId={storeId} initial={printSettings} /></div>,
    'tai-khoan': (
      <div className={KHUNG}>
        <p className="mb-4 text-sm text-muted">Khai báo để hiện mã VietQR ở màn Thanh toán và trên tờ tạm tính.</p>
        {/* Không đặt key: section tự đồng bộ ba ô khi `initial` đổi, để giữ trạng thái "Đã lưu" */}
        <BankAccountSection initial={bank} />
      </div>
    ),
    'ca-ngay': <div className="space-y-4"><CashShiftSetting initial={cashShiftRequired} /><BusinessDaySection initial={businessDayStart} /></div>,
    'am-thanh': <div className={KHUNG}><BellSettingsSection initial={bell} /></div>,
    'quy-trinh': <WorkflowSettingsForm key={storeId} initial={workflow} context="owner-readonly" />,
  }

  return (
    <SettingsLayout
      sections={SETTINGS_SECTIONS.map((s) => ({ ...s, summary: summaries[s.id], content: content[s.id], wide: s.id === 'quy-trinh' }))}
    />
  )
}
