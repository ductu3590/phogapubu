import { createRoot } from 'react-dom/client'
import TemplateEditor from '@/app/admin/settings/bill-template/template-editor'
import { parseBillTemplate } from '@/lib/bill-template'

// Trang chỉnh mẫu hoá đơn chạy thật trong trình duyệt, đặt trong khung giống IconRailShell. Server action bị thay bằng
// window.goiServer (xem template-editor.spec.ts) nên không chạm mạng, không chạm DB.
const w = window as unknown as { props?: Record<string, unknown>; daBam: number }
w.daBam = 0

createRoot(document.getElementById('root')!).render(
  <div className="flex h-dvh min-h-0 w-full flex-col overflow-hidden bg-slate-50 md:flex-row">
    <aside className="h-14 shrink-0 border-b border-slate-200 bg-white md:h-auto md:w-[76px] md:border-r">
      <a href="/admin/pos" onClick={(e) => { e.preventDefault(); w.daBam++ }}>POS</a>
    </aside>
    <main className="relative min-h-0 min-w-0 flex-1 overflow-y-auto">
      <div className="flex h-full min-h-0 flex-col">
        <TemplateEditor
          store={{ name: 'Yên Garden', address: '236 Hoàng Liên, P. Yên Bái, Lào Cai', phone: null }}
          now="2026-12-29T12:00:00.000Z"
          initial={parseBillTemplate(null)}
          printTest={{ mode: 'agent', stationId: 'st-quay' }}
          {...w.props}
        />
      </div>
    </main>
  </div>,
)
