-- Mig 160: list_open_table_sessions — `guest_name` là tên gõ tay (mig 159), không có thì tên đặt bàn; thêm `note`.
-- `party_size` giữ nguyên (chỉ có từ đặt bàn). Cần mig 158 và 159.
--
-- Vá tại chỗ (pg_get_functiondef + replace + EXECUTE). Neo phải khớp đúng một lần, không khớp thì RAISE.

DO $mig$
DECLARE
  v_sig    regprocedure := 'public.list_open_table_sessions(uuid)'::regprocedure;
  v_def    text := pg_get_functiondef(v_sig);
  v_anchor text := $a$guest_data.guest_name, guest_data.party_size,$a$;
  v_count  integer;
BEGIN
  IF position('s.customer_name' in v_def) > 0 THEN
    RAISE EXCEPTION 'mig 160: list_open_table_sessions đã được vá rồi';
  END IF;
  -- plpgsql chỉ phân giải tên cột lúc chạy: thiếu mig 159 thì vá vẫn "được" nhưng POS hỏng.
  IF (SELECT count(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'table_sessions'
         AND column_name IN ('customer_name', 'note')) <> 2 THEN
    RAISE EXCEPTION 'mig 160: thiếu cột table_sessions.customer_name / note — áp mig 159 trước';
  END IF;
  v_count := (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'mig 160: neo khớp % lần (cần đúng 1) — thân hàm prod đã khác, không vá', v_count;
  END IF;
  EXECUTE replace(v_def, v_anchor,
    $n$COALESCE(NULLIF(btrim(s.customer_name), ''), guest_data.guest_name) AS guest_name, guest_data.party_size, s.note,$n$);
END
$mig$;

NOTIFY pgrst, 'reload schema';
