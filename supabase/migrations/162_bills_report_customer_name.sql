-- Mig 162: get_bills_report hiện tên khách gõ tay (table_sessions.customer_name, mig 159) giống POS, cả bill đã thu
-- lẫn bàn đang chờ thu. Không có tên gõ tay thì như cũ (tên đặt bàn → tên trên đơn). Chỉ đổi hai trường tên.
-- Cần thiết vì nhập mâm (mig 161) giữ tên của mâm đích, còn báo cáo lấy đặt bàn đến sớm nhất.
--
-- Vá tại chỗ (pg_get_functiondef + replace + EXECUTE). Mỗi neo là một dòng, phải khớp đúng một lần.

DO $mig$
DECLARE
  v_sig    regprocedure := 'public.get_bills_report(uuid,date)'::regprocedure;
  v_def    text := pg_get_functiondef(v_sig);
  v_paid   text := $a$'customer_name', COALESCE($a$;
  v_wait   text := $a$'customer_name', (SELECT NULLIF(btrim(r.customer_name), '') FROM public.reservations r$a$;
  v_tail   text := $a$WHERE r.session_id = os.id ORDER BY r.arrived_at NULLS LAST LIMIT 1),$a$;
  v_count  integer;
  a text;
BEGIN
  IF position('ts.customer_name' in v_def) > 0 THEN
    RAISE EXCEPTION 'mig 162: get_bills_report đã được vá rồi';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'table_sessions'
         AND column_name IN ('customer_name', 'note')) <> 2 THEN
    RAISE EXCEPTION 'mig 162: thiếu cột table_sessions.customer_name / note — áp mig 159 trước';
  END IF;
  FOREACH a IN ARRAY ARRAY[v_paid, v_wait, v_tail] LOOP
    v_count := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
    IF v_count <> 1 THEN
      RAISE EXCEPTION 'mig 162: neo "%" khớp % lần (cần đúng 1) — thân hàm prod đã khác, không vá', a, v_count;
    END IF;
  END LOOP;

  -- Bill đã thu: tên gõ tay đứng trước hai nguồn cũ.
  v_def := replace(v_def, v_paid, v_paid
    || $n$(SELECT NULLIF(btrim(ts.customer_name), '') FROM public.table_sessions ts WHERE ts.id = ANY(b.session_ids) AND NULLIF(btrim(ts.customer_name), '') IS NOT NULL ORDER BY ts.opened_at, ts.id LIMIT 1), $n$);
  -- Bàn chờ thu: bọc câu tra đặt bàn cũ trong COALESCE (đóng ngoặc ở dòng cuối của nó).
  v_def := replace(v_def, v_wait,
    $n$'customer_name', COALESCE((SELECT NULLIF(btrim(ts.customer_name), '') FROM public.table_sessions ts WHERE ts.id = os.id), (SELECT NULLIF(btrim(r.customer_name), '') FROM public.reservations r$n$);
  v_def := replace(v_def, v_tail,
    $n$WHERE r.session_id = os.id ORDER BY r.arrived_at NULLS LAST LIMIT 1)),$n$);
  EXECUTE v_def;
END
$mig$;

NOTIFY pgrst, 'reload schema';
