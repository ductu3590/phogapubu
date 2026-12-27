import { requireAdminPageOrRedirect } from '@/lib/auth/operator'
import { ROLE_LABEL } from '@/lib/auth/roles'
import { createClient } from '@/lib/supabase/server'
import { listOpenTableSessions } from '@/lib/actions/table-session'
import { loadFloorLayout } from '@/lib/actions/floor-layout'
import type { PosMenuCategory } from './manual-order-sheet'
import type { ServingPeriod } from '@/lib/pos-timeline'
import PosClient from './pos-client'
import { ToastProvider } from '@/components/ui/toast'
import { listOpenServiceRequests } from '@/lib/actions/service-requests'
import { listReservationQueue } from '@/lib/actions/reservations'
import { listReservationPreorderQueue } from '@/lib/actions/reservation-preorders'
import { listReservationCustomerCalls } from '@/lib/actions/reservation-customer-calls'
import { loadActiveMenuDiscounts } from '@/lib/menu/active-discounts'
import { discountMenuPrices } from '@/lib/menu/menu-discount'

function queueRange() {
  const now = Date.now()
  return {
    recentSince: new Date(now - 24 * 60 * 60 * 1000).toISOString(),
    futureUntil: new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString(),
  }
}

// Màn POS thu ngân (Timeline) — chỉ chủ quán. Kèm giờ phục vụ + bước giờ / khoảng giữ bàn của
// đặt bàn để dựng trục giờ. AdminLayout đã chặn, kiểm lại ở đây cho fail-closed theo tầng.
export default async function PosPage() {
  const operator = await requireAdminPageOrRedirect('pos')

  const supabase = await createClient()

  // Thực đơn + topping + giảm giá không phụ thuộc gì → bắt đầu ngay, chạy song song với quy trình / thông tin quán
  // (2026-11-16: trước đây 5 câu hỏi DB nối tiếp nhau, mỗi câu một chặng mạng).
  // Promise.resolve(...): query builder supabase-js chỉ GỬI request khi bị then/await — bọc lại để nó chạy ngay.
  const categoriesPromise = Promise.resolve(supabase
    .from('menu_categories')
    .select('id, name, sort_order, menu_items(id, name, price, is_available, sort_order, menu_item_toppings(topping_id), menu_item_variants(id, name, price, is_available, sort_order))')
    .eq('store_id', operator.storeId)
    .eq('is_active', true)
    .order('sort_order'))
  const toppingsPromise = Promise.resolve(supabase
    .from('toppings')
    .select('id, name, price, is_available, sort_order')
    .eq('store_id', operator.storeId)
    .eq('is_available', true)
    .order('sort_order'))
  // Giảm giá món / danh mục đang hiệu lực (mig 115) — chỉ để vẽ giá; add_order_line tự trừ ở server.
  const discountsPromise = loadActiveMenuDiscounts(supabase, operator.storeId)

  const [{ data: workflow }, { data: storeRow }] = await Promise.all([
    supabase.rpc('get_public_store_workflow', { p_store_id: operator.storeId }),
    supabase.from('stores').select('name, bank_bin, bank_account_number, bank_account_name').eq('id', operator.storeId).maybeSingle(),
  ])

  const workflowSettings = workflow as {
    payment_timing?: 'prepay' | 'postpay'
    reservations_enabled?: boolean
    serving_hours?: ServingPeriod[] | null
    slot_interval_minutes?: number
    planning_hold_minutes?: number
  } | null
  const reservationsEnabled = workflowSettings?.reservations_enabled === true
  const floorPromise = loadFloorLayout()
  // Email người đang đăng nhập — hiện cạnh nhãn vai trò trên thanh trên (máy quầy dùng chung, cần biết ai đang trực).
  const userPromise = supabase.auth.getUser()
  const sessionsPromise = listOpenTableSessions()
  const requestsPromise = listOpenServiceRequests()
  const reservationsPromise = reservationsEnabled
    ? listReservationQueue(queueRange())
    : Promise.resolve(null)
  const preordersPromise = reservationsEnabled
    ? listReservationPreorderQueue()
    : Promise.resolve(null)
  const customerCallsPromise = reservationsEnabled ? listReservationCustomerCalls() : Promise.resolve(null)

  const [{ data: categoryRows }, { data: toppingRows }, discounts] = await Promise.all([
    categoriesPromise, toppingsPromise, discountsPromise,
  ])

  const toppingById = new Map((toppingRows ?? []).map((topping) => [topping.id as string, topping]))
  const categories: PosMenuCategory[] = (categoryRows ?? []).map((category) => ({
    id: category.id as string,
    name: category.name as string,
    items: ((category.menu_items ?? []) as unknown as Array<{
      id: string; name: string; price: number; is_available: boolean; sort_order: number
      menu_item_toppings: { topping_id: string }[]
      menu_item_variants: { id: string; name: string; price: number; is_available: boolean; sort_order: number }[]
    }>)
      .filter((item) => item.is_available)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((item) => {
        const priced = discountMenuPrices(
          item.price,
          (item.menu_item_variants ?? [])
            .filter((variant) => variant.is_available)
            .sort((a, b) => a.sort_order - b.sort_order)
            .map((variant) => ({ id: variant.id, name: variant.name, price: variant.price })),
          discounts.byItem.get(item.id),
        )
        return {
          id: item.id,
          name: item.name,
          price: priced.price,
          originalPrice: priced.originalPrice,
          discountBadge: priced.badge,
          toppings: (item.menu_item_toppings ?? [])
            .map((row) => toppingById.get(row.topping_id))
            .filter((topping): topping is NonNullable<typeof topping> => !!topping)
            .map((topping) => ({ id: topping.id as string, name: topping.name as string, price: topping.price as number })),
          variants: priced.variants,
          hasVariantGroup: (item.menu_item_variants ?? []).length > 0,
        }
      }),
  }))

  const [floor, res, requests, reservationQueue, preorderQueue, customerCalls, userRes] = await Promise.all([
    floorPromise, sessionsPromise, requestsPromise, reservationsPromise, preordersPromise, customerCallsPromise, userPromise,
  ])

  return (
    <ToastProvider placement="pos">
    <PosClient
      storeName={(storeRow?.name as string | undefined) ?? 'Quán'}
      bankAccount={storeRow ? { bank_bin: storeRow.bank_bin, bank_account_number: storeRow.bank_account_number, bank_account_name: storeRow.bank_account_name } : null}
      servingHours={Array.isArray(workflowSettings?.serving_hours) ? workflowSettings.serving_hours : []}
      slotIntervalMinutes={workflowSettings?.slot_interval_minutes ?? 30}
      planningHoldMinutes={workflowSettings?.planning_hold_minutes ?? 120}
      storeId={operator.storeId}
      initialRequests={requests.ok ? requests.requests : []}
      initialRequestError={requests.ok ? null : requests.error}
      reservationsEnabled={reservationsEnabled}
      initialReservations={reservationQueue?.ok ? reservationQueue.reservations : []}
      initialReservationError={reservationQueue && !reservationQueue.ok ? reservationQueue.error : null}
      initialPreorders={preorderQueue?.ok ? preorderQueue.rows : []}
      initialPreorderError={preorderQueue && !preorderQueue.ok ? preorderQueue.error : null}
      initialCustomerCalls={customerCalls?.ok ? customerCalls.value : []}
      paymentTiming={
        workflowSettings?.payment_timing ??
        'prepay'
      }
      initialFloor={floor.ok ? floor.snapshot : null}
      initialFloorError={floor.ok ? null : floor.error}
      categories={categories}
      initialSessions={res.ok ? res.sessions : []}
      canArrange={operator.role === 'store_owner'}
      operatorRoleLabel={ROLE_LABEL[operator.role]}
      operatorEmail={userRes.data.user?.email ?? null}
      initialError={res.ok ? null : res.error}
    />
    </ToastProvider>
  )
}
