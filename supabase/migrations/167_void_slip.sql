-- Mig 167: phiếu huỷ món. In ở quầy khi thu ngân bỏ món hoặc giảm số lượng, để cầm xuống bếp báo dừng.
--   • get_void_slip(món, lần sửa) — dựng dữ liệu phiếu từ DB, không có tiền. `event_key` định danh MỘT lần huỷ:
--     bỏ → khôi phục → bỏ lại là hai lần, ra hai phiếu.
--   • print_jobs nhận thêm kind 'void_slip'. Không vá hàm nào đang chạy.

BEGIN;
-- Đổi ràng buộc ở cuối file cần khoá độc quyền print_jobs. Chờ quá 3 giây thì bỏ cả mig rồi chạy lại: lệnh ALTER đang chờ
-- khoá chặn mọi lượt hỏi việc của phần mềm in xếp sau nó.
SET LOCAL lock_timeout = '3s';

CREATE FUNCTION public.get_void_slip(p_order_item_id uuid, p_change_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_item public.order_items%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_change public.order_item_quantity_changes%ROWTYPE;
  v_event_key text;
  v_quantity integer;
  v_reason text;
  v_decided_by uuid;
  v_at timestamptz;
  v_requested_by uuid;
BEGIN
  SELECT * INTO v_item FROM public.order_items WHERE id = p_order_item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy món trong bill';
  END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = v_item.order_id;
  IF NOT public.is_store_pos_operator(v_order.store_id) THEN
    RAISE EXCEPTION 'Bạn không có quyền in phiếu huỷ món';
  END IF;

  IF p_change_id IS NULL THEN
    IF v_item.void_type IS DISTINCT FROM 'cancelled' THEN
      RAISE EXCEPTION 'Món này chưa bị bỏ, không có phiếu huỷ';
    END IF;
    v_at := v_item.voided_at;
    v_event_key := 'item:' || v_item.id || ':' || extract(epoch FROM v_at);
    v_quantity := v_item.quantity;
    v_reason := v_item.void_reason;
    v_decided_by := v_item.voided_by;
  ELSE
    SELECT * INTO v_change
      FROM public.order_item_quantity_changes
     WHERE id = p_change_id AND order_item_id = v_item.id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Không tìm thấy lần giảm số lượng của món này';
    END IF;
    IF v_change.new_quantity >= v_change.old_quantity THEN
      RAISE EXCEPTION 'Lần sửa này không giảm số lượng, không có phiếu huỷ';
    END IF;
    v_at := v_change.changed_at;
    v_event_key := 'change:' || v_change.id;
    v_quantity := v_change.old_quantity - v_change.new_quantity;
    v_reason := v_change.reason;
    v_decided_by := v_change.changed_by;
  END IF;

  -- Duyệt và sửa món nằm trong một giao dịch nên cùng now(): trùng giờ tuyệt đối là đúng yêu cầu của lần huỷ này.
  SELECT requested_by INTO v_requested_by
    FROM public.order_item_void_requests
   WHERE order_item_id = v_item.id AND status = 'approved' AND decided_at = v_at;

  RETURN jsonb_build_object(
    'store_id', v_order.store_id,
    'event_key', v_event_key,
    'table_label', public.bills_report_table_label(ARRAY[v_order.session_id], ARRAY[v_order.id], v_order.order_type),
    'item_name', v_item.item_name,
    'toppings', COALESCE(
      (SELECT jsonb_agg(t.topping ->> 'name' ORDER BY t.ord)
         FROM jsonb_array_elements(v_item.selected_toppings) WITH ORDINALITY AS t(topping, ord)),
      '[]'::jsonb),
    'quantity', v_quantity,
    'reason', v_reason,
    'requested_by_name', public.operator_display_name(v_requested_by),
    'decided_by_name', public.operator_display_name(v_decided_by),
    'at', v_at,
    'menu_item_id', v_item.menu_item_id);
END
$function$;

REVOKE ALL ON FUNCTION public.get_void_slip(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_void_slip(uuid, uuid) TO authenticated;

-- Khoá giữ tới lúc COMMIT nên để lệnh này CUỐI file.
ALTER TABLE public.print_jobs
  DROP CONSTRAINT print_jobs_kind_check,
  ADD CONSTRAINT print_jobs_kind_check
    CHECK (kind IN ('kitchen_ticket', 'table_slip', 'bill', 'day_report', 'shift_report', 'test', 'void_slip'));

NOTIFY pgrst, 'reload schema';

COMMIT;
