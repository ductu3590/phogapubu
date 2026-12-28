-- Mig 158: list_open_table_sessions trả thêm
--   • guest_name, party_size của phiên — lấy từ đặt bàn đã nhận khách (reservations.session_id). Không chép vào phiên:
--     sửa đặt bàn thì POS thấy theo. Đợt 2 thêm tên gõ tay (table_sessions.customer_name) thì COALESCE đè lên ở đây.
--   • confirmed_at, confirmed_by_name của từng đơn và rejected_by_name của đơn bị từ chối — lịch sử duyệt ở tab "Lượt gọi".
--
-- Vá tại chỗ (pg_get_functiondef + replace + EXECUTE). Mỗi neo phải khớp đúng số lần, không khớp thì RAISE.
-- Thân đã vá vẫn còn neo, nên kiểm `guest_name` trước để không chạy lại lần hai. Cần mig 157.

DO $mig$
DECLARE
  v_sig regprocedure := 'public.list_open_table_sessions(uuid)'::regprocedure;
  v_def text := pg_get_functiondef(v_sig);
  v_order  text := $a$'created_by_name', public.operator_display_name(o.created_by),$a$;
  v_reject text := $a$'rejected_at', o.rejected_at,$a$;
  v_column text := $a$(s.status = 'closed') AS needs_review,$a$;
  v_join   text := $a$) AS rejected_data ON true$a$;
  v_count  integer;
  r record;
BEGIN
  IF position('guest_name' in v_def) > 0 THEN
    RAISE EXCEPTION 'mig 158: list_open_table_sessions đã được vá rồi';
  END IF;
  FOR r IN SELECT * FROM (VALUES (v_order, 2), (v_reject, 1), (v_column, 1), (v_join, 1)) AS a(anchor, expected) LOOP
    v_count := (length(v_def) - length(replace(v_def, r.anchor, ''))) / length(r.anchor);
    IF v_count <> r.expected THEN
      RAISE EXCEPTION 'mig 158: neo "%" khớp % lần (cần đúng %) — thân hàm prod đã khác, không vá', r.anchor, v_count, r.expected;
    END IF;
  END LOOP;

  v_def := replace(v_def, v_order, v_order
    || $n$ 'confirmed_at', o.confirmed_at, 'confirmed_by_name', public.operator_display_name(o.confirmed_by),$n$);
  v_def := replace(v_def, v_reject, v_reject
    || $n$ 'rejected_by_name', public.operator_display_name(o.rejected_by),$n$);
  v_def := replace(v_def, v_column, v_column
    || $n$ guest_data.guest_name, guest_data.party_size,$n$);
  v_def := replace(v_def, v_join, v_join || $n$
    LEFT JOIN LATERAL (
      -- mig 158: khách của đặt bàn đã ngồi vào phiên này
      SELECT (array_agg(rv.customer_name ORDER BY rv.arrived_at NULLS LAST, rv.id))[1] AS guest_name,
             SUM(rv.party_size)::integer AS party_size
      FROM public.reservations rv
      WHERE rv.session_id = s.id
    ) AS guest_data ON true$n$);
  EXECUTE v_def;
END
$mig$;

-- Hàm trên chạy mỗi lần POS tải lại, tra đặt bàn theo phiên cho từng bàn đang mở.
CREATE INDEX reservations_session ON public.reservations (session_id) WHERE session_id IS NOT NULL;

NOTIFY pgrst, 'reload schema';
