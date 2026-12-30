// Ai phụ trách bàn nào ở màn nhân viên: người gọi món bằng màn nhân viên, xác nhận món ra hoặc xin huỷ món.
// Gọi món ở POS không tính: thu ngân nhập hộ, không đứng bàn. Một bàn có thể có nhiều người.
import type { OpenTableSession } from '@/lib/actions/table-session'
import { isPlaceholderName } from '@/lib/auth/real-name'

type Session = OpenTableSession
const orders = (s: Session) => s.orders.filter((o) => o.status !== 'cancelled')
const byStaff = (o: Session['orders'][number]) => o.order_source === 'staff'

/** Mình đã gọi món cho bàn này. */
const iOrdered = (s: Session) => orders(s).some((o) => byStaff(o) && o.items.some((i) => i.mine === 'ordered'))
export const isMyTable = (s: Session) => iOrdered(s) || orders(s).some((o) => o.items.some((i) => i.mine === 'touched'))

/** Tên những người KHÁC đang phụ trách, người gọi món đứng trước. */
export function otherCarers(s: Session, myName?: string | null): string[] {
  const names = new Set<string>()
  const add = (name?: string | null) => { if (name && name !== myName) names.add(name) }
  const list = orders(s)
  for (const o of list) if (byStaff(o) && !o.items.some((i) => i.mine === 'ordered')) add(o.created_by_name)
  for (const i of list.flatMap((o) => o.items)) {
    if (i.served_at) add(i.served_by_name)
    add(i.void_request?.requested_by_name)
  }
  return [...names]
}

const lastWord = (name: string) => name.trim().split(/\s+/).at(-1) ?? name

/** Gọi tên cho gọn; hai người trùng tên gọi, hoặc chưa đặt tên thật, thì để nguyên. */
export const shortName = (name: string, everyone: Iterable<string>) =>
  isPlaceholderName(name) || !/\p{L}{2}/u.test(lastWord(name)) || [...everyone].some((n) => n !== name && lastWord(n) === lastWord(name)) ? name : lastWord(name)

/** Nhãn trên thẻ bàn: gọi ai khi khách cần. */
export function carerLabel(s: Session, myName: string | null | undefined, everyone: Iterable<string>): string {
  const others = otherCarers(s, myName).map((n) => shortName(n, everyone)).join(', ')
  if (isMyTable(s)) return others ? 'Đang phụ trách cùng ' + others : 'Đang phụ trách'
  return others ? others + ' đang phụ trách' : 'Chưa ai phụ trách'
}

/**
 * Thứ hạng thẻ: bàn mình gọi món, bàn mình làm hộ, (mình chưa có bàn nào) bàn chưa ai phụ trách, còn lại.
 * kept = thứ hạng đang hiện, GIỮ NGUYÊN: thẻ nhảy giữa lúc đang bấm là bấm nhầm bàn.
 */
export function rankTables(list: Session[], myName?: string | null, kept?: ReadonlyMap<string, number>): Map<string, number> {
  const busy = list.some((s) => !s.needs_review && isMyTable(s))
  const rank = (s: Session) => iOrdered(s) ? 0 : isMyTable(s) ? 1 : !busy && otherCarers(s, myName).length === 0 ? 2 : 3
  return new Map(list.map((s) => [s.session_id, kept?.get(s.session_id) ?? rank(s)]))
}
