import { describe, expect, it } from 'vitest'
import type { OpenTableSession } from '@/lib/actions/table-session'
import { isMyTable, myTablesFirst } from './my-tables'

const table = (id: string, mine: Array<string | null | undefined>, status = 'confirmed') =>
  ({ session_id: id, orders: [{ status, items: mine.map((m) => ({ mine: m })) }] }) as unknown as OpenTableSession

describe('bàn đang phụ trách', () => {
  it('gọi món hay bấm hộ đều tính; lượt đã huỷ và DB chưa có mig 172 thì không', () => {
    expect(isMyTable(table('A', [null, 'ordered']))).toBe(true)
    expect(isMyTable(table('A', ['touched']))).toBe(true)
    expect(isMyTable(table('A', [null, undefined]))).toBe(false)
    expect(isMyTable(table('A', ['ordered'], 'cancelled'))).toBe(false)
  })
  it('bàn mình gọi món lên đầu, bàn bấm hộ đứng yên', () => {
    const list = [table('A', [null]), table('B', ['touched']), table('C', ['ordered']), table('D', [null]), table('E', ['ordered'])]
    expect(myTablesFirst(list).map((s) => s.session_id)).toEqual(['C', 'E', 'A', 'B', 'D'])
  })
})
