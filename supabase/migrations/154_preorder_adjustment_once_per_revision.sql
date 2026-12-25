-- 154: phiếu điều chỉnh món đặt trước chỉ cấp MỘT lần cho mỗi phiên bản.
--
-- Từ mig 153 thu ngân sửa được món sau khi đã in, nên phiếu điều chỉnh thành chuyện thường ngày. Bản cũ của
-- request_reservation_preorder_print chỉ chặn trùng phiếu GỐC: hai máy cùng bấm in (hoặc bấm hai lần liền) thì bếp nhận
-- hai phiếu đủ món cho cùng một phiên bản. Hàm đã khoá dòng đơn nên kiểm ở đây là hết đua.
-- In lại phiên bản đã có phiếu vẫn được, bằng loại 'reprint' (có lý do, phiếu ghi "IN LẠI").
--
-- Vá tại chỗ trên bản đang chạy; lệch neo thì RAISE. Không chạy lại file này.
BEGIN;
DO $mig154$
DECLARE
  v_sig regprocedure := 'public.request_reservation_preorder_print(uuid,integer,text,uuid,text)'::regprocedure;
  v_def text := pg_get_functiondef(v_sig);
  v_anchor text := 'IF p_kind = ''reprint'' AND (p_reason IS NULL';
BEGIN
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'mig 154: không thấy đúng một chuỗi neo trong request_reservation_preorder_print';
  END IF;
  IF position('mig 154' IN v_def) > 0 THEN RAISE EXCEPTION 'mig 154: đã áp'; END IF;
  EXECUTE replace(v_def, v_anchor,
    'IF p_kind = ''adjustment'' AND EXISTS (SELECT 1 FROM public.reservation_preorder_print_jobs j WHERE j.order_id=o.id AND j.revision=p_revision) THEN -- mig 154'
    || E'\n    RAISE EXCEPTION ''Phiên bản món này đã có phiếu; cần thêm thì bấm In lại'';'
    || E'\n  END IF;\n  ' || v_anchor);
END
$mig154$;
COMMIT;
