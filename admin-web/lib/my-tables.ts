// Bàn người đang xem phụ trách (trường mine, mig 172). Một bàn có thể có nhiều người phụ trách.
import type { OpenTableSession } from '@/lib/actions/table-session'

type Session = Pick<OpenTableSession, 'orders'>

const has = (session: Session, kinds: string[]) =>
  session.orders.some((o) => o.status !== 'cancelled' && o.items.some((i) => kinds.includes(i.mine ?? '')))

/** Đã gọi món, xác nhận món ra hoặc xin huỷ món ở bàn này. */
export const isMyTable = (session: Session) => has(session, ['ordered', 'touched'])

/** Bàn mình gọi món lên đầu. Bàn chỉ bấm hộ ĐỨNG YÊN: thẻ nhảy giữa lúc đang bấm là bấm nhầm bàn. */
export const myTablesFirst = <T extends Session>(sessions: T[]): T[] => {
  const ordered = (s: T) => has(s, ['ordered'])
  return [...sessions.filter(ordered), ...sessions.filter((s) => !ordered(s))]
}
