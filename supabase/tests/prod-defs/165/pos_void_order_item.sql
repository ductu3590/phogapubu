CREATE OR REPLACE FUNCTION public.pos_void_order_item(p_order_item_id uuid, p_void_type text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_item public.order_items%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_total integer;
  v_lock_session uuid; -- mig 132
BEGIN
  IF p_void_type NOT IN ('cancelled', 'gift') THEN
    RAISE EXCEPTION 'Loại điều chỉnh không hợp lệ';
  END IF;

  SELECT oi.* INTO v_item
  FROM public.order_items oi
  WHERE oi.id = p_order_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy món trong bill';
  END IF;

  -- mig 132: khoá PHIÊN trước rồi mới khoá ĐƠN, cùng thứ tự với collect_table_bill (khoá phiên → ghi đơn).
  -- Ngược thứ tự là deadlock khi thu ngân bấm thu đúng lúc máy khác bỏ / tặng / sửa món.
  SELECT o.session_id INTO v_lock_session FROM public.orders o WHERE o.id = v_item.order_id;
  IF v_lock_session IS NOT NULL THEN
    PERFORM 1 FROM public.table_sessions WHERE id = v_lock_session FOR UPDATE;
  END IF;
  SELECT * INTO v_order
  FROM public.orders
  WHERE id = v_item.order_id
  FOR UPDATE;

  -- mig 132: đơn vừa bị dời sang mâm khác giữa hai bước khoá → khoá đang giữ không phải phiên của đơn.
  IF v_order.session_id IS DISTINCT FROM v_lock_session THEN
    RAISE EXCEPTION 'Bill vừa thay đổi ở máy khác, tải lại rồi thử lại';
  END IF;

  IF NOT public.is_store_pos_operator(v_order.store_id) THEN
    RAISE EXCEPTION 'Bạn không có quyền sửa bill';
  END IF;

  IF v_order.payment_received_at IS NOT NULL
    OR v_order.status = 'cancelled'
    OR v_order.voucher_id IS NOT NULL THEN
    RAISE EXCEPTION 'Bill này không còn được điều chỉnh';
  END IF;

  -- Gọi lặp lại cùng một thao tác là idempotent, không được ghi đè audit ban đầu.
  IF v_item.void_type IS NOT NULL THEN
    IF v_item.void_type = p_void_type THEN
      RETURN jsonb_build_object(
        'order_id', v_order.id,
        'total_amount', v_order.total_amount,
        'already_applied', true
      );
    END IF;
    RAISE EXCEPTION 'Món đã được điều chỉnh, hãy khôi phục trước';
  END IF;

  UPDATE public.order_items
  SET void_type = p_void_type,
      voided_at = now(),
      voided_by = auth.uid(),
      void_reason = NULLIF(btrim(p_reason), '')
  WHERE id = v_item.id;

  v_total := public.recompute_order_total(v_order.id);

  UPDATE public.table_sessions
  SET last_activity_at = now()
  WHERE id = v_order.session_id;

  RETURN jsonb_build_object('order_id', v_order.id, 'total_amount', v_total);
END;
$function$;
