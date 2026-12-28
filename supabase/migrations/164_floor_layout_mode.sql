-- Mig 164: pos_get_floor_layout trả thêm `mode` và `lines` (mig 163). Web cũ bỏ qua hai khoá này.
--
-- Vá tại chỗ (pg_get_functiondef + replace + EXECUTE). Neo phải khớp đúng một lần, không khớp thì RAISE.

DO $mig$
DECLARE
  v_sig    regprocedure := 'public.pos_get_floor_layout()'::regprocedure;
  v_def    text := pg_get_functiondef(v_sig);
  v_anchor text := $a$'version', s.table_layout_version,$a$;
  v_count  integer;
BEGIN
  IF position('s.table_layout_mode' in v_def) > 0 THEN
    RAISE EXCEPTION 'mig 164: pos_get_floor_layout đã được vá rồi';
  END IF;
  -- plpgsql chỉ phân giải tên cột lúc chạy: thiếu mig 163 thì vá vẫn "được" nhưng POS hỏng.
  IF (SELECT count(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'stores'
         AND column_name IN ('table_layout_mode', 'table_layout_lines')) <> 2 THEN
    RAISE EXCEPTION 'mig 164: thiếu cột stores.table_layout_mode / table_layout_lines — áp mig 163 trước';
  END IF;
  v_count := (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'mig 164: neo khớp % lần (cần đúng 1) — thân hàm prod đã khác, không vá', v_count;
  END IF;
  EXECUTE replace(v_def, v_anchor,
    $n$'version', s.table_layout_version, 'mode', s.table_layout_mode, 'lines', s.table_layout_lines,$n$);
END
$mig$;

NOTIFY pgrst, 'reload schema';
