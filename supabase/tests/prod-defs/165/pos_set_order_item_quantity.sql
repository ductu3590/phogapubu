CREATE OR REPLACE FUNCTION public.pos_set_order_item_quantity(p_order_item_id uuid, p_quantity integer, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_item public.order_items%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_total integer;
  v_lock_session uuid; -- mig 132
BEGIN
  IF p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 999 THEN
    RAISE EXCEPTION 'Số lượng phải từ 1 đến 999 (bỏ hẳn món thì dùng "Bỏ món")';
  END IF;
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'Cần ghi lý do sửa số lượng';
  END IF;

  SELECT oi.* INTO v_item FROM public.order_items oi WHERE oi.id = p_order_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy món trong bill';
  END IF;

  -- mig 132: khoá PHIÊN trước rồi mới khoá ĐƠN, cùng thứ tự với collect_table_bill (khoá phiên → ghi đơn).
  -- Ngược thứ tự là deadlock khi thu ngân bấm thu đúng lúc máy khác bỏ / tặng / sửa món.
  SELECT o.session_id INTO v_lock_session FROM public.orders o WHERE o.id = v_item.order_id;
  IF v_lock_session IS NOT NULL THEN
    PERFORM 1 FROM public.table_sessions WHERE id = v_lock_session FOR UPDATE;
  END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = v_item.order_id FOR UPDATE;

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

  IF v_item.void_type IS NOT NULL THEN
    RAISE EXCEPTION 'Món đã được Bỏ/Tặng, hãy khôi phục trước khi sửa số lượng';
  END IF;

  IF v_item.quantity = p_quantity THEN
    RETURN jsonb_build_object('order_id', v_order.id, 'total_amount', v_order.total_amount, 'already_applied', true);
  END IF;

  INSERT INTO public.order_item_quantity_changes
    (store_id, order_id, order_item_id, item_name, old_quantity, new_quantity, reason, changed_by)
  VALUES
    (v_order.store_id, v_order.id, v_item.id, v_item.item_name, v_item.quantity, p_quantity, v_reason, auth.uid());

  UPDATE public.order_items SET quantity = p_quantity WHERE id = v_item.id;

  v_total := public.recompute_order_total(v_order.id);

  UPDATE public.table_sessions SET last_activity_at = now() WHERE id = v_order.session_id;

  RETURN jsonb_build_object('order_id', v_order.id, 'total_amount', v_total);
END;
$function$;
