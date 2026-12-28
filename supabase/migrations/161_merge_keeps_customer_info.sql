-- Mig 161: merge_session_into_tray không làm mất tên khách, ghi chú và đặt bàn của mâm nguồn. Cần mig 159.
--   • Tên mâm đích: gõ tay đích → đặt bàn đích → gõ tay nguồn → đặt bàn nguồn; ghi vào customer_name của đích
--     để đặt bàn chuyển sang không đổi tên đang hiện.
--   • Ghi chú: nối "đích · nguồn", cắt ở 200.
--   • reservations.session_id chuyển sang đích (số khách cộng lại ở list_open_table_sessions).
--
-- Thứ tự khoá: PHIÊN → ĐẶT BÀN → ĐƠN. Chuyển đặt bàn phải đứng TRƯỚC lệnh chuyển đơn: release_reservation_preorder
-- khoá đặt bàn rồi mới khoá đơn (quy ước ở đầu mig 153), làm ngược là deadlock.
--
-- Vá tại chỗ (pg_get_functiondef + replace + EXECUTE). Neo là MỘT dòng (lệnh chuyển đơn, sau khi đã khoá hai phiên
-- và kiểm quyền); phải khớp đúng một lần.

DO $mig$
DECLARE
  v_sig    regprocedure := 'public.merge_session_into_tray(uuid,uuid)'::regprocedure;
  v_def    text := pg_get_functiondef(v_sig);
  v_anchor text := $a$  update orders set session_id = p_target_session_id where session_id = p_session_id;$a$;
  v_new    text := $n$  -- mig 161: tính tên TRƯỚC khi chuyển đặt bàn — chuyển xong thì không còn biết đặt bàn nào của bên nào.
  update table_sessions
     set customer_name = left(coalesce(
           nullif(btrim(v_dst.customer_name), ''),
           (select nullif(btrim(r.customer_name), '') from public.reservations r
             where r.session_id = p_target_session_id order by r.arrived_at nulls last, r.id limit 1),
           nullif(btrim(v_src.customer_name), ''),
           (select nullif(btrim(r.customer_name), '') from public.reservations r
             where r.session_id = p_session_id order by r.arrived_at nulls last, r.id limit 1)), 60),
         note = nullif(left(concat_ws(' · ', nullif(v_dst.note, ''), nullif(v_src.note, '')), 200), '')
   where id = p_target_session_id;
  update public.reservations set session_id = p_target_session_id where session_id = p_session_id;

$n$;
  v_count  integer;
BEGIN
  IF position('mig 161' in v_def) > 0 THEN
    RAISE EXCEPTION 'mig 161: merge_session_into_tray đã được vá rồi';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'table_sessions'
         AND column_name IN ('customer_name', 'note')) <> 2 THEN
    RAISE EXCEPTION 'mig 161: thiếu cột table_sessions.customer_name / note — áp mig 159 trước';
  END IF;
  v_count := (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'mig 161: neo khớp % lần (cần đúng 1) — thân hàm prod đã khác, không vá', v_count;
  END IF;
  -- Checkout trên Windows có thể là CRLF; thân hàm trên prod là LF.
  EXECUTE replace(v_def, v_anchor, replace(v_new, E'\r\n', E'\n') || v_anchor);
END
$mig$;

NOTIFY pgrst, 'reload schema';
