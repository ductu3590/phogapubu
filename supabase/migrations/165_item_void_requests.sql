-- Mig 165: nhân viên xin huỷ món, thu ngân duyệt ở POS. Tiền và số lượng chỉ đổi khi đã duyệt.
--   • order_item_void_requests — ghi chỉ qua RPC và trigger dưới đây; mỗi món tối đa một yêu cầu `pending`.
--     Không lưu phiên: đơn có thể dời sang mâm khác, đọc phiên qua đơn.
--   • request_item_void (mọi vai của quán) · decide_item_void (thu ngân, quản lý, chủ quán). Duyệt gọi lại
--     pos_void_order_item / pos_set_order_item_quantity đang chạy, không tự tính tiền.
--   • Trigger trên order_items: thu ngân tự bỏ / tặng món đang có yêu cầu chờ, hoặc tự giảm đủ số đang xin, thì yêu cầu
--     đóng theo.
-- Mig 166 cho POS và màn nhân viên đọc yêu cầu.
--
-- `pending` KHÔNG có nghĩa là "đang chờ ở POS": bill thu tiền, đơn huỷ hay bàn đóng rồi vẫn để lại dòng pending. Muốn
-- biết yêu cầu nào còn chờ thì đọc qua list_open_table_sessions (mig 166), đừng đếm thẳng bảng này.
--
-- ⚠️ THỨ TỰ KHOÁ: MÓN → YÊU CẦU → PHIÊN → ĐƠN. Các RPC sửa bill (mig 132) khoá món → phiên → đơn và trigger đụng
-- yêu cầu khi đang giữ món; khoá phiên trước món là deadlock.

BEGIN;
-- Khoá ngoại và trigger cần khoá stores, orders, order_items tới lúc COMMIT. Chờ quá 3 giây thì bỏ cả mig rồi chạy lại:
-- lệnh đang chờ khoá chặn mọi lượt ghi đơn xếp sau nó.
SET LOCAL lock_timeout = '3s';

CREATE TABLE public.order_item_void_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  order_item_id uuid NOT NULL REFERENCES public.order_items(id) ON DELETE CASCADE,
  quantity integer NOT NULL CHECK (quantity > 0),
  reason text NOT NULL CHECK (btrim(reason) <> '' AND char_length(reason) <= 200),
  requested_by uuid NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by uuid,
  decided_at timestamptz
);
CREATE UNIQUE INDEX order_item_void_requests_one_pending
  ON public.order_item_void_requests(order_item_id) WHERE status = 'pending';
-- list_open_table_sessions tìm yêu cầu mới nhất của từng món
CREATE INDEX order_item_void_requests_item_idx
  ON public.order_item_void_requests(order_item_id, requested_at DESC);
CREATE INDEX order_item_void_requests_order_idx ON public.order_item_void_requests(order_id);

ALTER TABLE public.order_item_void_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY store_read_item_void_requests ON public.order_item_void_requests
  FOR SELECT TO authenticated USING (public.is_store_scoped_operator(store_id));
REVOKE ALL ON public.order_item_void_requests FROM anon, authenticated;
GRANT SELECT ON public.order_item_void_requests TO authenticated;

-- ============================================================
-- Trigger: món bị bỏ / tặng / giảm đủ số đang xin ở bất kỳ đường nào thì yêu cầu đang chờ đóng theo
-- ============================================================
CREATE FUNCTION public.close_item_void_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  -- Bỏ món, hoặc MỘT lần giảm từ số đang xin trở lên = đúng điều nhân viên xin (để chờ tiếp thì duyệt là trừ hai lần);
  -- tặng món = không huỷ. Giảm ít hơn số xin thì vẫn chờ. Khôi phục món sau đó không làm yêu cầu sống lại.
  UPDATE public.order_item_void_requests
     SET status = CASE WHEN NEW.void_type IS NULL OR NEW.void_type = 'cancelled' THEN 'approved' ELSE 'rejected' END,
         decided_by = auth.uid(),
         decided_at = now()
   WHERE order_item_id = NEW.id
     AND status = 'pending'
     AND (NEW.void_type IS NOT NULL OR OLD.quantity - NEW.quantity >= quantity);
  RETURN NULL;
END
$function$;

REVOKE ALL ON FUNCTION public.close_item_void_request() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER close_item_void_request
  AFTER UPDATE OF void_type, quantity ON public.order_items
  FOR EACH ROW
  WHEN (OLD.void_type IS NULL AND (NEW.void_type IS NOT NULL OR NEW.quantity < OLD.quantity))
  EXECUTE FUNCTION public.close_item_void_request();

-- ============================================================
-- Xin huỷ
-- ============================================================
CREATE FUNCTION public.request_item_void(p_order_item_id uuid, p_quantity integer, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_item public.order_items%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_reason text := btrim(COALESCE(p_reason, ''), E' \t\r\n');
  v_lock_session uuid;
  v_session public.table_sessions%ROWTYPE;
  v_workflow jsonb;
  v_request uuid;
BEGIN
  IF v_reason = '' THEN
    RAISE EXCEPTION 'Cần ghi lý do huỷ món';
  END IF;
  IF char_length(v_reason) > 200 THEN
    RAISE EXCEPTION 'Lý do tối đa 200 ký tự';
  END IF;

  -- Khoá món → yêu cầu → phiên → đơn (xem đầu file).
  SELECT * INTO v_item FROM public.order_items WHERE id = p_order_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy món trong bill';
  END IF;
  SELECT id INTO v_request
    FROM public.order_item_void_requests
   WHERE order_item_id = v_item.id AND status = 'pending'
     FOR UPDATE;
  SELECT session_id INTO v_lock_session FROM public.orders WHERE id = v_item.order_id;
  -- Dừng TRƯỚC khi khoá đơn: món đặt trước chưa có bàn được write_preorder_revision khoá đơn → món, ngược với ở đây.
  IF v_lock_session IS NULL THEN
    RAISE EXCEPTION 'Món này chưa gắn với bàn nào, không xin huỷ được';
  END IF;
  SELECT * INTO v_session FROM public.table_sessions WHERE id = v_lock_session FOR UPDATE;
  SELECT * INTO v_order FROM public.orders WHERE id = v_item.order_id FOR UPDATE;
  -- Đơn vừa dời sang mâm khác giữa hai bước khoá → khoá đang giữ không phải phiên của đơn.
  IF v_order.session_id IS DISTINCT FROM v_lock_session THEN
    RAISE EXCEPTION 'Bill vừa thay đổi ở máy khác, tải lại rồi thử lại';
  END IF;

  -- is_store_scoped_operator cho superadmin MEVO qua mọi quán; xin huỷ món chỉ dành cho người của quán.
  IF NOT public.is_store_scoped_operator(v_order.store_id)
    OR EXISTS (SELECT 1 FROM public.mevo_operators WHERE user_id = auth.uid() AND role = 'mevo_superadmin') THEN
    RAISE EXCEPTION 'Bạn không có quyền xin huỷ món';
  END IF;

  -- Chỉ nhận ở bàn list_open_table_sessions còn trả về: đang mở, hoặc hết hạn còn nợ. Bàn khác thì không ai thấy yêu cầu.
  IF (v_session.status = 'open' OR (v_session.status = 'closed' AND v_session.close_reason = 'expired')) IS NOT TRUE THEN
    RAISE EXCEPTION 'Bàn đã đóng, không xin huỷ được nữa';
  END IF;
  -- Cùng điều kiện với các RPC sửa bill: xin được thì phải duyệt được.
  IF v_order.payment_received_at IS NOT NULL
    OR v_order.status = 'cancelled'
    OR v_order.voucher_id IS NOT NULL THEN
    RAISE EXCEPTION 'Bill này không còn được điều chỉnh';
  END IF;
  IF v_item.void_type IS NOT NULL THEN
    RAISE EXCEPTION 'Món đã được Bỏ/Tặng, không xin huỷ được nữa';
  END IF;

  -- Khớp `needs_pos_confirmation` của list_open_table_sessions (mig 128). Huỷ lẻ từng món ở lượt chưa duyệt có thể
  -- để lại một lượt rỗng chặn đóng bàn.
  IF v_order.status = 'pending' AND v_order.order_source NOT IN ('pos', 'reservation_preorder') THEN
    v_workflow := public.store_workflow_snapshot(v_order.store_id);
    IF (CASE WHEN v_order.order_source = 'staff' THEN v_workflow ->> 'staff_order_release_policy'
             ELSE v_workflow ->> 'kitchen_release_policy' END) IS DISTINCT FROM 'automatic' THEN
      RAISE EXCEPTION 'Lượt này chưa được duyệt, nhờ thu ngân từ chối cả lượt';
    END IF;
  END IF;

  IF v_request IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'request_id', v_request, 'already', true);
  END IF;

  IF p_quantity IS NULL OR p_quantity < 1 OR p_quantity > v_item.quantity THEN
    RAISE EXCEPTION 'Số lượng xin huỷ phải từ 1 đến %', v_item.quantity;
  END IF;

  INSERT INTO public.order_item_void_requests (store_id, order_id, order_item_id, quantity, reason, requested_by)
  VALUES (v_order.store_id, v_order.id, v_item.id, p_quantity, v_reason, auth.uid())
  RETURNING id INTO v_request;

  -- POS và màn nhân viên nghe table_sessions qua Realtime: chạm phiên để các màn tải lại.
  UPDATE public.table_sessions SET last_activity_at = now() WHERE id = v_order.session_id;

  RETURN jsonb_build_object('ok', true, 'request_id', v_request, 'already', false);
END
$function$;

REVOKE ALL ON FUNCTION public.request_item_void(uuid, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_item_void(uuid, integer, text) TO authenticated;

-- ============================================================
-- Duyệt / không duyệt
-- ============================================================
CREATE FUNCTION public.decide_item_void(p_request_id uuid, p_approve boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_item public.order_items%ROWTYPE;
  v_request public.order_item_void_requests%ROWTYPE;
  v_item_id uuid;
  v_lock_session uuid;
  v_order_session uuid;
  v_change uuid;
BEGIN
  IF p_approve IS NULL THEN
    RAISE EXCEPTION 'Cần chọn duyệt hay không duyệt';
  END IF;

  -- Đọc không khoá chỉ để biết món, rồi khoá món TRƯỚC yêu cầu (xem đầu file) và đọc lại yêu cầu dưới khoá.
  SELECT order_item_id INTO v_item_id FROM public.order_item_void_requests WHERE id = p_request_id;
  SELECT * INTO v_item FROM public.order_items WHERE id = v_item_id FOR UPDATE;
  SELECT * INTO v_request FROM public.order_item_void_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy yêu cầu';
  END IF;
  IF NOT public.is_store_pos_operator(v_request.store_id) THEN
    RAISE EXCEPTION 'Bạn không có quyền duyệt huỷ món';
  END IF;
  IF v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'Yêu cầu này đã được xử lý';
  END IF;
  IF p_approve AND (v_item.void_type IS NOT NULL OR v_item.quantity < v_request.quantity) THEN
    RAISE EXCEPTION 'Món đã thay đổi, xem lại bill';
  END IF;

  -- Đóng yêu cầu trước khi sửa món, để trigger không còn gì phải làm. RPC bên dưới lỗi thì cả giao dịch quay lại.
  UPDATE public.order_item_void_requests
     SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
         decided_by = auth.uid(),
         decided_at = now()
   WHERE id = v_request.id;

  IF p_approve THEN
    -- Hai RPC này tự khoá phiên → đơn, chặn bill đã thu, tính lại tổng và chạm last_activity_at của phiên.
    IF v_request.quantity = v_item.quantity THEN
      PERFORM public.pos_void_order_item(v_item.id, 'cancelled', v_request.reason);
    ELSE
      PERFORM public.pos_set_order_item_quantity(v_item.id, v_item.quantity - v_request.quantity, v_request.reason);
      -- changed_at = now() là giờ BẮT ĐẦU giao dịch: "dòng mới nhất" có thể là của giao dịch khác mở sau mà ghi trước.
      SELECT id INTO STRICT v_change
        FROM public.order_item_quantity_changes
       WHERE order_item_id = v_item.id AND changed_at = now();
    END IF;
  ELSE
    SELECT session_id INTO v_lock_session FROM public.orders WHERE id = v_item.order_id;
    IF v_lock_session IS NOT NULL THEN
      PERFORM 1 FROM public.table_sessions WHERE id = v_lock_session FOR UPDATE;
    END IF;
    SELECT session_id INTO v_order_session FROM public.orders WHERE id = v_item.order_id FOR UPDATE;
    IF v_order_session IS DISTINCT FROM v_lock_session THEN
      RAISE EXCEPTION 'Bill vừa thay đổi ở máy khác, tải lại rồi thử lại';
    END IF;
    UPDATE public.table_sessions SET last_activity_at = now() WHERE id = v_order_session;
  END IF;

  RETURN jsonb_build_object('ok', true, 'order_item_id', v_item.id, 'change_id', v_change);
END
$function$;

REVOKE ALL ON FUNCTION public.decide_item_void(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.decide_item_void(uuid, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
