-- Mig 172: nhân viên xác nhận món đã ra bàn, theo từng dòng món. Chỉ để theo dõi: không đụng tiền, trạng thái đơn hay bếp.
--   • order_items.served_quantity / served_at / served_by. Món coi là đã ra khi served_quantity >= quantity: thu ngân
--     tăng số lượng sau đó thì dòng tự về "chưa ra", giảm thì vẫn là đã ra.
--   • set_item_served(món, đã ra?) — mọi vai của quán; gọi lại với false để bỏ xác nhận bấm nhầm.
--   • read_open_sessions: mỗi món trong `orders[].items[]` có thêm `served_at`, `served_by_name` (null = chưa ra).
--     và mine theo người đang đọc: ordered = họ gọi lượt này, touched = họ xác nhận ra / xin huỷ món.
-- Màn hình tự cập nhật nhờ trigger zz_bao_doi sẵn có trên order_items (mig 170). Cần mig 156, 170 và 171.
-- Chỉ thêm, web cũ chạy như thường.
--
-- ⚠️ set_item_served chỉ khoá MÓN, không khoá phiên / đơn, nên không thể khoá chéo với các RPC tiền.

BEGIN;
-- Thêm cột cần khoá order_items tới lúc COMMIT. Chờ quá 3 giây thì bỏ cả mig rồi chạy lại.
SET LOCAL lock_timeout = '3s';

ALTER TABLE public.order_items
  ADD COLUMN served_quantity integer,
  ADD COLUMN served_at timestamptz,
  ADD COLUMN served_by uuid;

CREATE FUNCTION public.set_item_served(p_order_item_id uuid, p_served boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_item public.order_items%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_session public.table_sessions%ROWTYPE;
  v_workflow jsonb;
BEGIN
  IF p_served IS NULL THEN
    RAISE EXCEPTION 'Cần chọn món đã ra hay chưa';
  END IF;

  SELECT * INTO v_item FROM public.order_items WHERE id = p_order_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy món trong bill';
  END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = v_item.order_id;

  -- is_store_scoped_operator cho superadmin MEVO qua mọi quán; việc này chỉ dành cho người của quán.
  IF NOT public.is_store_scoped_operator(v_order.store_id)
    OR EXISTS (SELECT 1 FROM public.mevo_operators WHERE user_id = auth.uid() AND role = 'mevo_superadmin') THEN
    RAISE EXCEPTION 'Bạn không có quyền xác nhận món';
  END IF;

  SELECT * INTO v_session FROM public.table_sessions WHERE id = v_order.session_id;
  IF v_session.status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'Bàn đã đóng, không xác nhận món được nữa';
  END IF;
  IF v_order.status = 'cancelled' OR v_item.void_type = 'cancelled' THEN
    RAISE EXCEPTION 'Món đã huỷ, không xác nhận được';
  END IF;

  -- Khớp `needs_pos_confirmation` của read_open_sessions (mig 128): lượt chưa duyệt thì bếp chưa làm.
  IF v_order.status = 'pending' AND v_order.order_source NOT IN ('pos', 'reservation_preorder') THEN
    v_workflow := public.store_workflow_snapshot(v_order.store_id);
    IF (CASE WHEN v_order.order_source = 'staff' THEN v_workflow ->> 'staff_order_release_policy'
             ELSE v_workflow ->> 'kitchen_release_policy' END) IS DISTINCT FROM 'automatic' THEN
      RAISE EXCEPTION 'Lượt này chưa được duyệt nên món chưa ra được';
    END IF;
  END IF;

  IF p_served THEN
    -- Hai người cùng bấm: giữ người bấm trước.
    IF COALESCE(v_item.served_quantity, 0) < v_item.quantity THEN
      UPDATE public.order_items
         SET served_quantity = quantity, served_at = now(), served_by = auth.uid()
       WHERE id = v_item.id;
    END IF;
  ELSE
    UPDATE public.order_items
       SET served_quantity = NULL, served_at = NULL, served_by = NULL
     WHERE id = v_item.id;
  END IF;

  RETURN jsonb_build_object('ok', true);
END
$function$;

REVOKE ALL ON FUNCTION public.set_item_served(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_item_served(uuid, boolean) TO authenticated;

-- Vá read_open_sessions tại chỗ. Neo void_request (mig 166) có đúng MỘT lần, trong khối `orders`.
DO $mig$
DECLARE
  v_def    text := pg_get_functiondef('public.read_open_sessions(uuid,uuid[])'::regprocedure);
  v_anchor text := $a$'void_request', CASE WHEN oi.void_type IS NULL THEN ($a$;
  v_count  integer := (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor);
BEGIN
  IF position('served_at' in v_def) > 0 THEN
    RAISE EXCEPTION 'mig 172: read_open_sessions đã được vá rồi';
  END IF;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'mig 172: neo khớp % lần (cần đúng 1) — thân hàm đã khác, không vá', v_count;
  END IF;
  EXECUTE replace(v_def, v_anchor,
    $n$'served_at', CASE WHEN oi.served_quantity >= oi.quantity THEN oi.served_at END,
                   'served_by_name', CASE WHEN oi.served_quantity >= oi.quantity THEN public.operator_display_name(oi.served_by) END,
                   'mine', CASE WHEN o.created_by = auth.uid() THEN 'ordered'
                                WHEN oi.served_by = auth.uid() OR EXISTS (SELECT 1 FROM public.order_item_void_requests mv
                                  WHERE mv.order_item_id = oi.id AND mv.requested_by = auth.uid()) THEN 'touched' END,
                   $n$ || v_anchor);
END
$mig$;

COMMIT;

NOTIFY pgrst, 'reload schema';
