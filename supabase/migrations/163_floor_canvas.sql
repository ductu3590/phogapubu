-- Mig 163: xếp bàn trên một mặt sàn chung. Hai cột mới của quán (kiểu lưu + vạch kẻ) và RPC lưu mặt sàn.
--
-- `areas` = như cũ, mỗi khu một lưới riêng; `canvas` = mọi bàn chung một lưới, pos_x/pos_y là toạ độ chung.
-- pos_save_floor_canvas KHÔNG thay pos_save_floor_layout: nó kiểm vạch, gọi hàm cũ (khoá, phiên bản, khu, vị trí)
-- rồi ghi thêm hai cột. Lưu bằng hàm cũ sau đó không đụng hai cột này.

ALTER TABLE public.stores
  ADD COLUMN table_layout_mode text NOT NULL DEFAULT 'areas' CHECK (table_layout_mode IN ('areas', 'canvas')),
  ADD COLUMN table_layout_lines jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE FUNCTION public.pos_save_floor_canvas(p_version integer, p_areas jsonb, p_tables jsonb, p_lines jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_store uuid;
  v_line jsonb;
  v_lines jsonb := '[]'::jsonb;
  v_dir text;
  v_at numeric; v_from numeric; v_to numeric;
BEGIN
  SELECT store_id INTO v_store FROM public.mevo_operators
  WHERE user_id = auth.uid() AND role = 'store_owner' AND is_active = true AND public.operator_password_ok();
  IF v_store IS NULL THEN RAISE EXCEPTION 'Chỉ chủ quán được sửa sơ đồ POS'; END IF;

  -- p_lines đến từ trình duyệt: kiểm kiểu JSON trước khi ép số, để dữ liệu hỏng không ra lỗi ép kiểu của Postgres.
  -- Tách nhiều IF vì SQL không hứa thứ tự tính các vế của OR.
  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Vạch kẻ không hợp lệ'; END IF;
  IF jsonb_array_length(p_lines) > 300 THEN RAISE EXCEPTION 'Vạch kẻ không hợp lệ'; END IF;
  FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines) LOOP
    IF jsonb_typeof(v_line) <> 'object'
      OR jsonb_typeof(v_line->'at') IS DISTINCT FROM 'number'
      OR jsonb_typeof(v_line->'from') IS DISTINCT FROM 'number'
      OR jsonb_typeof(v_line->'to') IS DISTINCT FROM 'number'
    THEN RAISE EXCEPTION 'Vạch kẻ không hợp lệ'; END IF;
    v_dir := COALESCE(v_line->>'dir', '');
    v_at := (v_line->>'at')::numeric;
    v_from := (v_line->>'from')::numeric;
    v_to := (v_line->>'to')::numeric;
    -- v: khe trước cột `at`, chạy theo hàng. h: khe trước hàng `at`, chạy theo cột.
    IF v_dir NOT IN ('v', 'h')
      OR v_at <> trunc(v_at) OR v_from <> trunc(v_from) OR v_to <> trunc(v_to)
      OR v_at NOT BETWEEN 1 AND (CASE v_dir WHEN 'v' THEN 11 ELSE 199 END)
      OR v_from < 0 OR v_from > v_to
      OR v_to > (CASE v_dir WHEN 'v' THEN 199 ELSE 11 END)
    THEN RAISE EXCEPTION 'Vạch kẻ không hợp lệ'; END IF;
    -- Chỉ giữ đúng 4 khoá.
    v_lines := v_lines || jsonb_build_object(
      'dir', v_dir, 'at', v_at::integer, 'from', v_from::integer, 'to', v_to::integer);
  END LOOP;
  IF (SELECT count(*) <> count(DISTINCT value) FROM jsonb_array_elements(v_lines)) THEN
    RAISE EXCEPTION 'Vạch kẻ không hợp lệ';
  END IF;

  -- Hàm cũ ép kiểu p_areas / p_tables khi kiểm: phần tử hỏng ra lỗi lớp 22 bằng tiếng Anh, đổi sang tiếng Việt.
  -- Lỗi nghiệp vụ của hàm cũ (RAISE) không thuộc lớp này nên đi thẳng ra ngoài.
  BEGIN
    PERFORM public.pos_save_floor_layout(p_version, p_areas, p_tables);
  EXCEPTION WHEN data_exception THEN
    RAISE EXCEPTION 'Dữ liệu sơ đồ không hợp lệ';
  END;

  -- Hàm cũ chỉ cấm chồng nhau trong cùng khu; mặt sàn chung cấm trên toàn quán. Kiểm trên dòng ĐÃ GHI
  -- (đang bị khoá): không phải ép kiểu lại dữ liệu gửi lên, và RAISE ở đây hoàn tác cả lần lưu.
  IF EXISTS (SELECT 1 FROM public.tables WHERE store_id = v_store AND is_active
    GROUP BY pos_x, pos_y HAVING count(*) > 1)
  THEN RAISE EXCEPTION 'Có hai bàn chồng nhau trên sơ đồ'; END IF;

  UPDATE public.stores SET table_layout_mode = 'canvas', table_layout_lines = v_lines WHERE id = v_store;
  RETURN public.pos_get_floor_layout();
END;
$function$;

REVOKE ALL ON FUNCTION public.pos_save_floor_canvas(integer, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_save_floor_canvas(integer, jsonb, jsonb, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
