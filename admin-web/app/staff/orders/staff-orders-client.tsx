'use client'

import { useEffect, useState } from 'react'
import { watchStoreChanges } from '@/lib/store-changes'
import { createClient } from '@/lib/supabase/client'
import { paymentBadge } from '@/lib/order-payment-badge'
import { Badge, StatusDot } from '@/components/ui/badge'
import { EmptyState } from '@/components/ui/feedback'
import { orderStatusTone } from '@/components/ui/status'
import { isPosManualPending, shortOrderCode, staffOrderStatusLabel } from '@/lib/staff-order-display'
import { mapStaffOrderRow, mergeStaffOrders, STAFF_ORDER_SELECT, ACTIVE_STATUSES, type StaffOrder } from './types'

const dong = (n: number) => `${n.toLocaleString('vi-VN')}đ`

/** "19:20"; khách hẹn ngày khác thì kèm ngày, kẻo tưởng phải chuẩn bị ngay hôm nay. */
const arrivalLabel = (iso: string) => {
  const at = new Date(iso)
  const time = at.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
  return at.toDateString() === new Date().toDateString() ? time : `${time} ngày ${at.getDate()}/${at.getMonth() + 1}`
}

const STATUS_LABEL: Record<string, string> = {
  pending: 'Chờ xử lý', confirmed: 'Đã xác nhận', cooking: 'Đang làm', ready: 'Xong',
}

export default function StaffOrdersClient({
  storeId,
  initialOrders,
}: {
  storeId: string
  initialOrders: StaffOrder[]
}) {
  const [orders, setOrders] = useState<StaffOrder[]>(initialOrders)
  const [connected, setConnected] = useState(true)

  useEffect(() => {
    const client = createClient()

    // Đơn đang xử lý hôm nay; `pick` thu hẹp vào những đơn vừa đổi.
    async function read(pick?: { column: 'session_id' | 'id'; values: string[] }): Promise<StaffOrder[] | null> {
      const todayStart = new Date()
      todayStart.setHours(0, 0, 0, 0)
      let query = client
        .from('orders')
        .select(STAFF_ORDER_SELECT)
        .eq('store_id', storeId)
        .in('status', ACTIVE_STATUSES)
        .gte('created_at', todayStart.toISOString())
      if (pick) query = query.in(pick.column, pick.values)
      const { data, error } = await query.order('created_at', { ascending: false })
      return error ? null : (data ?? []).map(mapStaffOrderRow)
    }

    const watcher = watchStoreChanges({
      client,
      storeId,
      // dat_ban: đổi bàn hoặc đổi giờ khách đặt thì đọc lại hết (ít khi xảy ra). so_do: đổi tên bàn.
      topics: ['phien', 'don', 'dat_ban', 'so_do'],
      keyed: ['phien', 'don'],
      onConnected: setConnected,
      load: async (keys, stale) => {
        if (!keys) {
          const rows = await read()
          if (stale()) return
          if (rows) setOrders(rows)
          return rows !== null
        }
        const sessionIds = keys.phien ?? []
        const orderIds = keys.don ?? []
        const parts = await Promise.all([
          sessionIds.length ? read({ column: 'session_id', values: sessionIds }) : [],
          orderIds.length ? read({ column: 'id', values: orderIds }) : [],
        ])
        if (stale()) return
        const [bySession, byId] = parts
        if (!bySession || !byId) return false
        setOrders((prev) => mergeStaffOrders(prev, { sessionIds, orderIds }, [...bySession, ...byId]))
      },
    })
    return () => watcher.dispose()
  }, [storeId])

  return (
    <div className="mx-auto flex h-full max-w-md flex-col bg-background">
      <div className="flex shrink-0 items-center border-b border-border bg-surface px-4 py-3">
        <span className="inline-flex items-center gap-1.5 text-[13px] text-muted" role="status">
          <StatusDot tone={connected ? 'success' : 'neutral'} />
          {connected ? 'Đang cập nhật trực tiếp' : 'Mất kết nối — đang thử lại...'}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {orders.length === 0 ? (
          <EmptyState className="py-12">Chưa có đơn nào đang xử lý hôm nay.</EmptyState>
        ) : (
          <ul className="space-y-3">
            {orders.map((o) => {
              const received = !!(o.paymentReceivedAt || o.zalopayTransId)
              // Bàn trả sau lúc nào cũng "chưa thu" cho tới khi khách về, nhãn đó không giúp gì ở đây.
              const pay = o.sessionId && !received ? null : paymentBadge(o.paymentMethod, received, !!o.sessionId)
              return (
                <li key={o.id} className="rounded-xl border border-border bg-surface p-3">
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-semibold text-foreground">{o.tableNumber}</span>
                      <span className="font-mono text-[13px] text-muted">{shortOrderCode(o.id)}</span>
                      {o.orderSource === 'staff' && <span className="text-[13px] text-muted">· Đặt hộ</span>}
                      {o.arrivalAt && <span className="text-[13px] text-muted">· Khách đặt trước, đến {arrivalLabel(o.arrivalAt)}</span>}
                    </div>
                    <span className="shrink-0 font-semibold text-foreground tabular">{dong(o.totalAmount)}</span>
                  </div>

                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <Badge tone={isPosManualPending(o.status, o.orderSource) ? 'neutral' : orderStatusTone(o.status)}>
                      {staffOrderStatusLabel(o.status, o.orderSource, STATUS_LABEL)}
                    </Badge>
                    {pay && <Badge tone={pay.tone === 'received' ? 'success' : 'warning'}>{pay.label}</Badge>}
                    <span className="text-[13px] text-muted tabular">
                      {new Date(o.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>

                  <ul className="space-y-0.5">
                    {o.items.map((it) => (
                      <li key={it.id} className="text-sm text-foreground/80">
                        <span className="font-medium text-foreground tabular">×{it.quantity}</span> {it.name}
                      </li>
                    ))}
                  </ul>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
