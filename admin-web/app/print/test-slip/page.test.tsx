import { describe, expect, it, vi } from 'vitest'
import { parseBillTemplate } from '@/lib/bill-template'

const mocks = vi.hoisted(() => ({ template: vi.fn(), client: null as unknown }))
vi.mock('@/lib/auth/operator', () => ({ requireAdminPageOrRedirect: async () => ({ storeId: 'store-1', role: 'store_owner' }) }))
vi.mock('@/lib/print/load-bill-template', () => ({ loadBillTemplate: mocks.template }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => mocks.client }))

const Page = (await import('./page')).default

describe('/print/test-slip', () => {
  it('in thử theo mẫu của quán đang đăng nhập', async () => {
    mocks.client = { from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { name: 'Quán' }, error: null }) }) }) }) }
    const mau = parseBillTemplate({ blocks: [{ id: 'footer', text: 'Mẫu riêng' }] })
    mocks.template.mockResolvedValue(mau)
    const el = await Page()
    expect(el.props.template).toBe(mau)
    expect(el.props.testMode).toBe(true)
    expect(mocks.template).toHaveBeenCalledWith(mocks.client, 'store-1')
  })
})
