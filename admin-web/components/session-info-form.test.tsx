import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { OpenTableSession } from '@/lib/actions/table-session'

vi.mock('@/lib/actions/table-session', () => ({ setSessionInfo: vi.fn() }))

const { default: SessionInfoForm, SessionInfoView } = await import('./session-info-form')

const session = (extra: Partial<OpenTableSession>) => ({ session_id: 's1', ...extra }) as OpenTableSession

const view = (props: Partial<Parameters<typeof SessionInfoView>[0]> = {}) => renderToStaticMarkup(
  <SessionInfoView name="Anh Long" note="gần cửa" error={null} saving={false}
    onName={vi.fn()} onNote={vi.fn()} onSubmit={vi.fn()} onCancel={vi.fn()} {...props} />,
)

describe('SessionInfoForm', () => {
  it('điền sẵn tên đang hiện và ghi chú đã cắt khoảng trắng', () => {
    const html = renderToStaticMarkup(
      <SessionInfoForm session={session({ guest_name: ' Anh Long ', note: ' gần cửa ' })} onSaved={vi.fn()} onCancel={vi.fn()} />,
    )
    expect(html).toContain('value="Anh Long"')
    expect(html).toContain('>gần cửa</textarea>')
  })

  it('DB cũ không trả trường thì hai ô trống', () => {
    const html = renderToStaticMarkup(<SessionInfoForm session={session({})} onSaved={vi.fn()} onCancel={vi.fn()} />)
    expect(html).toContain('value=""')
    expect(html).toContain('></textarea>')
    expect(html).toContain('0/200')
  })
})

describe('SessionInfoView', () => {
  it('hai ô có nhãn, giới hạn độ dài, gợi ý, đếm ký tự và hai nút', () => {
    const html = view()
    expect(html).toContain('Tên khách')
    expect(html).toContain('Ghi chú')
    expect(html).toMatch(/<input[^>]*maxLength="60"/)
    expect(html).toMatch(/<textarea[^>]*maxLength="200"/)
    expect(html).toContain('Xoá trống thì dùng tên khách đã đặt bàn, nếu có.')
    expect(html).toContain('7/200')
    expect(html).toContain('>Đóng</span>')
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*><span[^>]*>Lưu<\/span>/)
    expect(html).not.toContain('role="alert"')
    expect(html).not.toContain('disabled=""')
  })

  it('đang lưu thì khoá ô và nút', () => {
    const html = view({ saving: true })
    expect(html).toMatch(/<input[^>]*disabled=""/)
    expect(html).toMatch(/<textarea[^>]*disabled=""/)
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*><span[^>]*>Đóng<\/span>/)
    expect(html).toMatch(/<button[^>]*aria-busy="true"/)
  })

  it('lỗi hiện trong form, giữ chữ đã gõ', () => {
    const html = view({ error: 'Bàn đã đóng, không sửa được nữa' })
    expect(html).toMatch(/<form[^]*<p role="alert"[^>]*>Bàn đã đóng, không sửa được nữa<\/p>[^]*<\/form>/)
    expect(html).toContain('value="Anh Long"')
    expect(html).toContain('>gần cửa</textarea>')
  })
})
