-- Mig 157: list_open_table_sessions trả thêm `created_by_name` cho từng đơn (cả đơn bị từ chối) — POS và hoá đơn
-- ghi được ai gọi lượt món đó. Cần operator_display_name (mig 156).
--
-- Vá tại chỗ (pg_get_functiondef + replace + EXECUTE). Neo phải khớp đúng 2 lần (đơn thường + đơn bị từ chối);
-- không khớp thì RAISE. Thân đã vá vẫn còn neo, nên kiểm `created_by_name` trước để không chạy lại lần hai.

DO $mig$
DECLARE
  v_sig    regprocedure := 'public.list_open_table_sessions(uuid)'::regprocedure;
  v_def    text := pg_get_functiondef(v_sig);
  v_anchor text := $a$'order_source', o.order_source,$a$;
  v_count  integer;
BEGIN
  IF position('created_by_name' in v_def) > 0 THEN
    RAISE EXCEPTION 'mig 157: list_open_table_sessions đã được vá rồi';
  END IF;
  v_count := (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor);
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'mig 157: neo khớp % lần (cần đúng 2) — thân hàm prod đã khác, không vá', v_count;
  END IF;
  EXECUTE replace(v_def, v_anchor,
    v_anchor || $n$ 'created_by_name', public.operator_display_name(o.created_by),$n$);
END
$mig$;

NOTIFY pgrst, 'reload schema';
