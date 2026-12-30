import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SettingsLayout, { type SettingsSection } from './settings-layout'

const dia = vi.hoisted(() => ({ chi: '' }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(dia.chi) }))
vi.mock('./use-leave-guard', () => ({ useLeaveGuard: () => ({ asking: false, stay: vi.fn(), leave: vi.fn() }) }))

const sections: SettingsSection[] = [
  { id: 'nhan-don', label: 'Nhận đơn', summary: 'Đang nhận', content: <p>ND-A</p> },
  { id: 'in-an', label: 'In ấn', summary: 'Một nơi', content: <p>ND-B</p> },
]
const muc = (html: string, ten: string) => html.match(new RegExp(`<section aria-label="${ten}"[^>]*>`))![0]

describe('khung Cài đặt chung', () => {
  beforeEach(() => { dia.chi = '' })
  it('mọi mục được dựng sẵn, chỉ một mục hiện', () => {
    const html = renderToStaticMarkup(<SettingsLayout sections={sections} />)
    expect(html).toContain('ND-A')
    expect(html).toContain('ND-B')
    expect(muc(html, 'Nhận đơn')).not.toContain('hidden=""')
    expect(muc(html, 'In ấn')).toContain('hidden=""')
  })
  it('mở thẳng một mục bằng ?muc=: mục đó hiện và sáng ở danh mục', () => {
    dia.chi = 'muc=in-an'
    const html = renderToStaticMarkup(<SettingsLayout sections={sections} />)
    expect(muc(html, 'In ấn')).not.toContain('hidden=""')
    expect(muc(html, 'Nhận đơn')).toContain('hidden=""')
    expect(html.match(/<button[^>]*aria-current="true"[^>]*>.*?<\/button>/)![0]).toContain('In ấn')
  })
})
