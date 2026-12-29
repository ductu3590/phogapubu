'use server'

import { createClient } from '@/lib/supabase/server'
import { requireOperator, requirePosOperatorStoreId } from '@/lib/auth/operator'
import { addItemsRpcFailure } from '@/lib/pos-add-items'
import { BILL_EDIT_CONNECTION_ERROR } from '@/lib/pos-bill-history'

// Dùng createClient() (phiên đăng nhập thật): RPC cần auth.uid() để ghi ai xin, ai duyệt.

type Failure = { ok: false; error: string }

async function callRpc(fn: string, args: Record<string, unknown>): Promise<{ ok: true; data: unknown } | Failure> {
  try {
    const supabase = await createClient()
    const { data, error } = await supabase.rpc(fn, args)
    if (!error) return { ok: true, data }
    // Không tới được DB thì message là chữ tiếng Anh của hạ tầng, không cho lên màn hình.
    return { ok: false, error: addItemsRpcFailure(error).uncertain ? BILL_EDIT_CONNECTION_ERROR : error.message }
  } catch (e) {
    console.warn(e)
    return { ok: false, error: BILL_EDIT_CONNECTION_ERROR }
  }
}

const denied = (e: unknown): Failure => ({ ok: false, error: e instanceof Error ? e.message : 'Không có quyền' })

export async function requestItemVoid(
  orderItemId: string,
  quantity: number,
  reason: string,
): Promise<{ ok: true } | Failure> {
  const cleanReason = String(reason ?? '').trim().slice(0, 200)
  if (!cleanReason) return { ok: false, error: 'Cần chọn lý do' }
  if (!Number.isInteger(quantity) || quantity < 1) return { ok: false, error: 'Số lượng phải từ 1 trở lên' }
  try {
    await requireOperator()
  } catch (e) {
    return denied(e)
  }

  const res = await callRpc('request_item_void', {
    p_order_item_id: orderItemId,
    p_quantity: quantity,
    p_reason: cleanReason,
  })
  if (!res.ok) return res
  if (!(res.data as { request_id?: string } | null)?.request_id) {
    return { ok: false, error: 'Dữ liệu phản hồi không hợp lệ' }
  }
  return { ok: true }
}

export async function decideItemVoid(
  requestId: string,
  approve: boolean,
): Promise<{ ok: true; orderItemId: string; changeId: string | null } | Failure> {
  try {
    await requirePosOperatorStoreId()
  } catch (e) {
    return denied(e)
  }

  const res = await callRpc('decide_item_void', { p_request_id: requestId, p_approve: approve })
  if (!res.ok) return res
  const row = res.data as { order_item_id?: string; change_id?: string | null } | null
  if (!row?.order_item_id) return { ok: false, error: 'Dữ liệu phản hồi không hợp lệ' }
  return { ok: true, orderItemId: row.order_item_id, changeId: row.change_id ?? null }
}
