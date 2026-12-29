CREATE OR REPLACE FUNCTION public.list_open_table_sessions(p_store_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_rows jsonb;
  v_kitchen_policy text; -- mig 128
  v_staff_policy text;
BEGIN
  IF NOT public.is_store_scoped_operator(p_store_id) THEN
    RAISE EXCEPTION 'Không có quyền';
  END IF;

  PERFORM public.expire_stale_table_sessions(p_store_id);

  -- mig 128: chính sách xuống bếp theo kênh, để đánh dấu đơn nào thật sự chờ POS duyệt.
  SELECT w ->> 'kitchen_release_policy', w ->> 'staff_order_release_policy'
    INTO v_kitchen_policy, v_staff_policy
    FROM (SELECT public.store_workflow_snapshot(p_store_id) AS w) x;

  SELECT COALESCE(jsonb_agg(row_data ORDER BY row_data.opened_at), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT s.id AS session_id,
           s.table_id,
           s.is_open_ordering,
           COALESCE(table_data.table_names, '[]'::jsonb) AS tables,
           COALESCE(table_data.label, '?') AS table_number,
           s.status,
           s.close_reason,
           s.opened_at,
           s.opened_by,
           s.last_activity_at,
           (s.host_zalo_user_id IS NOT NULL OR s.host_device_id IS NOT NULL) AS has_host,
           -- mig 108: chỉ phiên ĐANG MỞ mới có giảm giá. Phiên hết hạn còn nợ cũng nằm trong danh sách này
           -- nhưng close_table_session bỏ qua giảm giá của nó → trả null để POS không thu thiếu.
           CASE WHEN s.status = 'open' THEN s.bill_discount_type END AS bill_discount_type,
           CASE WHEN s.status = 'open' THEN s.bill_discount_value END AS bill_discount_value,
           (s.status = 'closed') AS needs_review, COALESCE(NULLIF(btrim(s.customer_name), ''), guest_data.guest_name) AS guest_name, guest_data.party_size, s.note,
           COALESCE(order_data.order_count, 0) AS order_count,
           COALESCE(order_data.total, 0) AS total,
           COALESCE(order_data.unpaid_total, 0) AS unpaid_total,
           COALESCE(order_data.cooking_count, 0) AS cooking_count,
           COALESCE((
             SELECT jsonb_agg(e.value || jsonb_build_object('needs_pos_confirmation',
                      e.value ->> 'status' = 'pending'
                      AND e.value ->> 'order_source' NOT IN ('pos', 'reservation_preorder')
                      AND CASE WHEN e.value ->> 'order_source' = 'staff' THEN v_staff_policy ELSE v_kitchen_policy END
                          IS DISTINCT FROM 'automatic')
                    ORDER BY e.ordinality)
               FROM jsonb_array_elements(order_data.orders) WITH ORDINALITY AS e(value, ordinality)
           ), '[]'::jsonb) AS orders,
           COALESCE(rejected_data.orders, '[]'::jsonb) AS rejected_orders
    FROM public.table_sessions s
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('id', t.id, 'table_number', t.table_number)
                        ORDER BY t.table_number) AS table_names,
             string_agg(t.table_number, ', ' ORDER BY t.table_number) AS label
      FROM public.session_tables st
      JOIN public.tables t ON t.id = st.table_id
      -- Phiên đang mở chỉ lấy bàn đang chiếm; bill timeout vẫn phải nói tên bàn đã mở lúc đầu.
      WHERE st.session_id = s.id
        AND (st.is_open OR s.status = 'closed')
    ) AS table_data ON true
    LEFT JOIN LATERAL (
      SELECT COUNT(*) AS order_count,
             SUM(o.total_amount) AS total,
             SUM(o.total_amount) FILTER (WHERE o.payment_received_at IS NULL) AS unpaid_total,
             COUNT(*) FILTER (WHERE o.status IN ('pending', 'confirmed', 'cooking')) AS cooking_count,
             jsonb_agg(jsonb_build_object(
               'id', o.id,
               'status', o.status,
               'created_at', o.created_at,
               'total_amount', o.total_amount,
               'order_source', o.order_source, 'created_by_name', public.operator_display_name(o.created_by), 'confirmed_at', o.confirmed_at, 'confirmed_by_name', public.operator_display_name(o.confirmed_by),
               'payment_received_at', o.payment_received_at,
               'items', COALESCE((
                 SELECT jsonb_agg(jsonb_build_object(
                   'id', oi.id,
                   'name', oi.item_name,
                   'quantity', oi.quantity,
                   'price', oi.item_price,
                   'toppings', oi.selected_toppings,
                   'void_type', oi.void_type,
                   'void_reason', oi.void_reason,
                   'voided_at', oi.voided_at,
                   'is_gift', oi.void_type = 'gift',
                   'qty_changes', COALESCE((
                     SELECT jsonb_agg(jsonb_build_object(
                       'old_quantity', c.old_quantity,
                       'new_quantity', c.new_quantity,
                       'reason', c.reason,
                       'changed_at', c.changed_at
                     ) ORDER BY c.changed_at)
                     FROM public.order_item_quantity_changes c
                     WHERE c.order_item_id = oi.id
                   ), '[]'::jsonb)
                 ) ORDER BY oi.id)
                 FROM public.order_items oi
                 WHERE oi.order_id = o.id
               ), '[]'::jsonb)
             ) ORDER BY o.created_at) AS orders
      FROM public.orders o
      WHERE o.session_id = s.id
        AND o.status <> 'cancelled'
    ) AS order_data ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object(
               'id', o.id,
               'status', o.status,
               'created_at', o.created_at,
               'total_amount', o.total_amount,
               'order_source', o.order_source, 'created_by_name', public.operator_display_name(o.created_by), 'confirmed_at', o.confirmed_at, 'confirmed_by_name', public.operator_display_name(o.confirmed_by),
               'payment_received_at', o.payment_received_at,
               'rejected_at', o.rejected_at, 'rejected_by_name', public.operator_display_name(o.rejected_by),
               'rejection_reason_code', o.rejection_reason_code,
               'rejection_reason_note', o.rejection_reason_note,
               'items', COALESCE((
                 SELECT jsonb_agg(jsonb_build_object(
                   'id', oi.id,
                   'name', oi.item_name,
                   'quantity', oi.quantity,
                   'price', oi.item_price,
                   'toppings', oi.selected_toppings,
                   'void_type', oi.void_type,
                   'void_reason', oi.void_reason,
                   'voided_at', oi.voided_at,
                   'is_gift', oi.void_type = 'gift',
                   'qty_changes', COALESCE((
                     SELECT jsonb_agg(jsonb_build_object(
                       'old_quantity', c.old_quantity,
                       'new_quantity', c.new_quantity,
                       'reason', c.reason,
                       'changed_at', c.changed_at
                     ) ORDER BY c.changed_at)
                     FROM public.order_item_quantity_changes c
                     WHERE c.order_item_id = oi.id
                   ), '[]'::jsonb)
                 ) ORDER BY oi.id)
                 FROM public.order_items oi
                 WHERE oi.order_id = o.id
               ), '[]'::jsonb)
             ) ORDER BY o.created_at) AS orders
      FROM public.orders o
      WHERE o.session_id = s.id
        AND o.status = 'cancelled'
        AND o.rejected_at IS NOT NULL
    ) AS rejected_data ON true
    LEFT JOIN LATERAL (
      -- mig 158: khách của đặt bàn đã ngồi vào phiên này
      SELECT (array_agg(rv.customer_name ORDER BY rv.arrived_at NULLS LAST, rv.id))[1] AS guest_name,
             SUM(rv.party_size)::integer AS party_size
      FROM public.reservations rv
      WHERE rv.session_id = s.id
    ) AS guest_data ON true
    WHERE s.store_id = p_store_id
      AND (
        s.status = 'open'
        OR (s.close_reason = 'expired' AND EXISTS (
          SELECT 1
          FROM public.orders o
          WHERE o.session_id = s.id
            AND o.status <> 'cancelled'
            AND o.payment_received_at IS NULL
        ))
      )
  ) AS row_data;

  RETURN v_rows;
END;
$function$
;
