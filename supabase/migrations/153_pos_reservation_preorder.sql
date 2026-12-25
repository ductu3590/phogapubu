-- 153: POS (chủ quán / thu ngân) chọn, sửa, bỏ món cho đặt bàn ĐÃ XÁC NHẬN, khách chưa đến.
--
-- Món vẫn là đơn `reservation_preorder` sẵn có: khi khách đến, trigger reservation_preorder_lifecycle_after
-- (mig 067) tự gắn đơn vào phiên bàn. KHÔNG có luồng tiền mới. Khoá khách tự sửa (mig 071) giữ nguyên.
--
-- Chỉ TẠO hàm mới, không đụng hàm đang sống nào. Thứ tự khoá: ĐẶT BÀN trước, ĐƠN sau
-- (như arrive_reservation / release_reservation_preorder).

BEGIN;

CREATE FUNCTION public.pos_save_reservation_preorder(
  p_reservation_id uuid,
  p_items jsonb,
  p_note text,
  p_expected_revision integer,
  p_client_request_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.reservations%ROWTYPE;
  o public.orders%ROWTYPE;
  m public.reservation_preorder_mutations%ROWTYPE;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_action text := 'revise';
  v_result jsonb;
  v_revision integer;
BEGIN
  -- Kiểm quyền trước khi khoá: người ngoài không được giữ khoá đặt bàn của quán.
  SELECT * INTO r FROM public.reservations WHERE id = p_reservation_id;
  IF NOT FOUND OR NOT public.is_store_pos_operator(r.store_id) THEN
    RAISE EXCEPTION 'Không có quyền chọn món cho đặt bàn này';
  END IF;
  IF p_client_request_id IS NULL THEN RAISE EXCEPTION 'Thiếu mã thao tác'; END IF;
  IF p_expected_revision IS NULL THEN RAISE EXCEPTION 'Thiếu phiên bản món đang xem'; END IF;

  SELECT * INTO r FROM public.reservations WHERE id = p_reservation_id FOR UPDATE;

  -- Gửi lại: xét TRƯỚC trạng thái và phiên bản (khách vừa đến vẫn phải nhận lại kết quả cũ).
  SELECT mu.* INTO m
  FROM public.reservation_preorder_mutations mu
  JOIN public.orders ord ON ord.id = mu.order_id
  WHERE ord.reservation_id = r.id
    AND ord.order_source = 'reservation_preorder'
    AND mu.client_request_id = p_client_request_id;
  IF FOUND THEN
    IF m.action NOT IN ('submit', 'revise')
       OR m.payload IS DISTINCT FROM jsonb_build_object('items', p_items, 'note', v_note, 'expected_revision', p_expected_revision) THEN
      RAISE EXCEPTION 'Mã thao tác đã dùng cho nội dung khác, vui lòng tải lại';
    END IF;
    SELECT * INTO o FROM public.orders WHERE id = m.order_id;
    RETURN jsonb_build_object(
      'ok', true,
      'already', true,
      'order_id', o.id,
      'revision', m.result_revision,
      'released_revision', o.released_preorder_revision,
      'total_amount', (SELECT rv.total_amount FROM public.reservation_preorder_revisions rv
                       WHERE rv.order_id = o.id AND rv.revision = m.result_revision)
    );
  END IF;

  IF r.status = 'arrived' THEN
    RAISE EXCEPTION 'Khách đã đến — thêm món trong bill của bàn';
  ELSIF r.status = 'pending' THEN
    RAISE EXCEPTION 'Hãy xác nhận đặt bàn trước khi chọn món';
  ELSIF r.status = 'change_requested' THEN
    RAISE EXCEPTION 'Khách đang xin đổi lịch, hãy xử lý trước khi chọn món';
  ELSIF r.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Đặt bàn đã kết thúc, không thể chọn món';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.stores s WHERE s.id = r.store_id AND s.payment_timing = 'postpay') THEN
    RAISE EXCEPTION 'Chỉ quán thu tiền sau mới chọn món trước được';
  END IF;

  -- write_preorder_revision không chặn p_items NULL (sẽ xoá hết món) nên chặn ở đây.
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Cần từ 1 đến 100 món';
  END IF;

  SELECT * INTO o
  FROM public.orders
  WHERE reservation_id = r.id
    AND store_id = r.store_id
    AND order_source = 'reservation_preorder'
    AND status <> 'cancelled'
  FOR UPDATE;

  IF FOUND THEN
    IF o.preorder_revision <> p_expected_revision THEN
      RAISE EXCEPTION 'Món đặt trước vừa được thay đổi, vui lòng tải lại';
    END IF;
  ELSE
    IF p_expected_revision <> 0 THEN
      RAISE EXCEPTION 'Món đặt trước vừa được thay đổi, vui lòng tải lại';
    END IF;
    IF EXISTS (SELECT 1 FROM public.orders WHERE store_id = r.store_id AND client_request_id = p_client_request_id) THEN
      RAISE EXCEPTION 'Mã thao tác đã dùng cho nội dung khác, vui lòng tải lại';
    END IF;
    v_action := 'submit';
    INSERT INTO public.orders(
      store_id, reservation_id, order_type, order_source, status, total_amount, payment_amount,
      payment_method, payment_instrument, client_request_id, preorder_edit_deadline, created_by
    ) VALUES (
      r.store_id, r.id, 'dine_in', 'reservation_preorder', 'pending', 0, 0,
      'cash', 'cash', p_client_request_id,
      r.arrival_at - make_interval(mins => r.reservation_preorder_edit_cutoff_minutes), auth.uid()
    ) RETURNING * INTO o;
  END IF;

  -- Lỗi món hết hàng ném từ add_order_line làm cả lần lưu quay lui.
  v_result := public.write_preorder_revision(o.id, r, p_items, p_note, p_client_request_id, p_expected_revision, v_action);
  v_revision := (v_result->>'revision')::integer;

  -- write_preorder_revision ghi cứng actor_kind = 'customer'.
  UPDATE public.reservation_preorder_revisions
  SET actor_kind = 'owner'
  WHERE order_id = o.id AND revision = v_revision;

  RETURN jsonb_build_object(
    'ok', true,
    'already', false,
    'order_id', o.id,
    'revision', v_revision,
    'released_revision', (v_result->>'released_revision')::integer,
    'total_amount', (v_result->>'total_amount')::integer
  );
END;
$$;
REVOKE ALL ON FUNCTION public.pos_save_reservation_preorder(uuid, jsonb, text, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_save_reservation_preorder(uuid, jsonb, text, integer, uuid) TO authenticated;

CREATE FUNCTION public.pos_cancel_reservation_preorder(
  p_order_id uuid,
  p_expected_revision integer,
  p_client_request_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  o public.orders%ROWTYPE;
  r public.reservations%ROWTYPE;
  m public.reservation_preorder_mutations%ROWTYPE;
  v_waste boolean;
BEGIN
  -- Đọc trước (chưa khoá) để biết đặt bàn cần khoá và kiểm quyền.
  SELECT * INTO o FROM public.orders WHERE id = p_order_id AND order_source = 'reservation_preorder';
  IF NOT FOUND OR NOT public.is_store_pos_operator(o.store_id) THEN
    RAISE EXCEPTION 'Không có quyền bỏ món đặt trước này';
  END IF;
  IF p_client_request_id IS NULL THEN RAISE EXCEPTION 'Thiếu mã thao tác'; END IF;
  IF p_expected_revision IS NULL THEN RAISE EXCEPTION 'Thiếu phiên bản món đang xem'; END IF;

  SELECT * INTO r FROM public.reservations WHERE id = o.reservation_id AND store_id = o.store_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy đặt bàn của món đặt trước'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;

  SELECT * INTO m FROM public.reservation_preorder_mutations
  WHERE order_id = o.id AND client_request_id = p_client_request_id;
  IF FOUND THEN
    IF m.action <> 'cancel' OR (m.payload->>'expected_revision')::integer IS DISTINCT FROM p_expected_revision THEN
      RAISE EXCEPTION 'Mã thao tác đã dùng cho nội dung khác, vui lòng tải lại';
    END IF;
    RETURN jsonb_build_object('ok', true, 'already', true,
      'waste_review_required', COALESCE((m.payload->>'waste_review_required')::boolean, false));
  END IF;

  IF r.status = 'arrived' THEN
    RAISE EXCEPTION 'Khách đã đến — thêm món trong bill của bàn';
  ELSIF r.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Chỉ bỏ món được khi đặt bàn đang ở trạng thái đã xác nhận';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.stores s WHERE s.id = r.store_id AND s.payment_timing = 'postpay') THEN
    RAISE EXCEPTION 'Chỉ quán thu tiền sau mới chọn món trước được';
  END IF;
  IF o.status = 'cancelled' OR o.preorder_revision <> p_expected_revision THEN
    RAISE EXCEPTION 'Món đặt trước vừa được thay đổi, vui lòng tải lại';
  END IF;

  -- Đã từng in phiếu thì bếp có thể đã làm: chờ chủ quán đóng hao hụt (như settle_reservation_preorders).
  v_waste := EXISTS (SELECT 1 FROM public.reservation_preorder_print_jobs j WHERE j.order_id = o.id);
  UPDATE public.orders
  SET status = 'cancelled', waste_review_required = v_waste, updated_at = now()
  WHERE id = o.id;

  INSERT INTO public.reservation_preorder_mutations(order_id, client_request_id, action, payload, result_revision)
  VALUES (o.id, p_client_request_id, 'cancel',
    jsonb_build_object('expected_revision', p_expected_revision, 'waste_review_required', v_waste),
    o.preorder_revision);

  RETURN jsonb_build_object('ok', true, 'already', false, 'waste_review_required', v_waste);
END;
$$;
REVOKE ALL ON FUNCTION public.pos_cancel_reservation_preorder(uuid, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_cancel_reservation_preorder(uuid, integer, uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
