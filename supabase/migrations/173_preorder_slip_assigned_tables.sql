-- 173: phiếu món đặt trước in TRƯỚC khi khách đến phải ghi bàn đã xếp cho khách.
--
-- request_reservation_preorder_print (mig 069) chỉ lấy bàn của phiên đang mở, nên khách chưa đến thì phiếu ghi
-- "Chưa nhận khách" dù đặt bàn đã có bàn. Hàng chờ ở POS đã đúng từ mig 072 nhờ reservation_preorder_table_numbers
-- (có phiên thì lấy bàn của phiên, chưa có thì lấy bàn đã xếp) → phiếu in dùng chung hàm đó.
--
-- Vá tại chỗ trên bản đang chạy; lệch neo thì RAISE. Không chạy lại file này.
BEGIN;
DO $mig173$
DECLARE
  v_sig regprocedure := 'public.request_reservation_preorder_print(uuid,integer,text,uuid,text)'::regprocedure;
  -- File có thể mang xuống dòng CRLF; hàm trong DB dùng LF.
  v_def text := replace(pg_get_functiondef(v_sig), E'\r', '');
  v_anchor text := replace($anchor$COALESCE((SELECT jsonb_agg(t.table_number ORDER BY t.table_number)
      FROM public.session_tables st JOIN public.tables t ON t.id=st.table_id
      WHERE st.session_id=o.session_id AND st.is_open),'[]'::jsonb)$anchor$, E'\r', '');
BEGIN
  IF to_regprocedure('public.reservation_preorder_table_numbers(public.orders)') IS NULL THEN
    RAISE EXCEPTION 'mig 173: thiếu hàm reservation_preorder_table_numbers (mig 072)';
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'mig 173: không thấy đúng một chuỗi neo trong request_reservation_preorder_print';
  END IF;
  EXECUTE replace(v_def, v_anchor, 'public.reservation_preorder_table_numbers(o)');
END
$mig173$;
COMMIT;
