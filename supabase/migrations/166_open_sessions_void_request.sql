-- Mig 166: list_open_table_sessions — mỗi món trong `orders[].items[]` có thêm `void_request`: yêu cầu huỷ mới nhất
-- của món nếu đang chờ hoặc bị từ chối ({id, quantity, reason, status, requested_at, requested_by_name}); yêu cầu
-- mới nhất đã duyệt, hoặc món đã bỏ / tặng → null. Chỉ thêm trường, web cũ không đổi. Cần mig 156 và 165.
--
-- Vá tại chỗ (pg_get_functiondef + replace + EXECUTE). Neo có mặt đúng HAI lần: khối `orders` rồi khối
-- `rejected_orders` (lượt bị từ chối không có gì để xin) — chỉ vá lần đầu. Không khớp thì RAISE.

DO $mig$
DECLARE
  v_sig    regprocedure := 'public.list_open_table_sessions(uuid)'::regprocedure;
  v_def    text := pg_get_functiondef(v_sig);
  v_anchor text := $a$'qty_changes', COALESCE(($a$;
  v_count  integer;
  v_pos    integer;
BEGIN
  IF position('order_item_void_requests' in v_def) > 0 THEN
    RAISE EXCEPTION 'mig 166: list_open_table_sessions đã được vá rồi';
  END IF;
  -- plpgsql chỉ phân giải tên bảng lúc chạy: thiếu mig 165 thì vá vẫn "được" nhưng POS hỏng.
  IF to_regclass('public.order_item_void_requests') IS NULL THEN
    RAISE EXCEPTION 'mig 166: thiếu bảng order_item_void_requests — áp mig 165 trước';
  END IF;
  v_count := (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor);
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'mig 166: neo khớp % lần (cần đúng 2) — thân hàm prod đã khác, không vá', v_count;
  END IF;
  v_pos := position(v_anchor in v_def);
  -- Lần đầu phải nằm trong khối orders, lần sau thì không.
  IF position(v_anchor in split_part(v_def, ') AS order_data ON true', 1)) = 0
    OR position(v_anchor in split_part(v_def, ') AS order_data ON true', 2)) = 0 THEN
    RAISE EXCEPTION 'mig 166: neo không nằm ở khối orders — thân hàm prod đã khác, không vá';
  END IF;

  EXECUTE overlay(v_def placing $n$'void_request', CASE WHEN oi.void_type IS NULL THEN (
                     -- mig 166: yêu cầu huỷ mới nhất; đã duyệt thì coi như không còn
                     SELECT CASE WHEN vr.status <> 'approved' THEN jsonb_build_object(
                              'id', vr.id,
                              'quantity', vr.quantity,
                              'reason', vr.reason,
                              'status', vr.status,
                              'requested_at', vr.requested_at,
                              'requested_by_name', public.operator_display_name(vr.requested_by)
                            ) END
                       FROM public.order_item_void_requests vr
                      WHERE vr.order_item_id = oi.id
                      ORDER BY vr.requested_at DESC, vr.id DESC
                      LIMIT 1
                   ) END,
                   $n$ from v_pos for 0);
END
$mig$;

NOTIFY pgrst, 'reload schema';
