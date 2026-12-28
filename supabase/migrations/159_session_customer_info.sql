-- Mig 159: tên khách và ghi chú của bàn, do người phục vụ / thu ngân gõ tay.
--   • table_sessions.customer_name (≤ 60), note (≤ 200) — chỉ cho quán xem: không in lên bill / phiếu bếp,
--     không trả cho Mini App.
--   • set_session_info: NULL = không đổi, chuỗi rỗng = xoá. Mọi vai của quán đều sửa được.
-- Mig 160 cho POS đọc hai cột này, mig 161 giữ chúng khi nhập mâm.

ALTER TABLE public.table_sessions
  ADD COLUMN customer_name text CHECK (char_length(customer_name) <= 60),
  ADD COLUMN note text CHECK (char_length(note) <= 200);

CREATE FUNCTION public.set_session_info(p_session_id uuid, p_customer_name text DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_s public.table_sessions%rowtype;
  v_name text := btrim(p_customer_name, E' \t\r\n');
  v_note text := btrim(p_note, E' \t\r\n');
BEGIN
  -- Khoá phiên rồi mới kiểm trạng thái: thu tiền / nhập mâm đang chạy thì chờ xong mới biết bàn còn mở không.
  SELECT * INTO v_s FROM public.table_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy bàn';
  END IF;
  IF NOT public.is_store_scoped_operator(v_s.store_id) THEN
    RAISE EXCEPTION 'Không có quyền sửa bàn này';
  END IF;
  IF v_s.status <> 'open' THEN
    RAISE EXCEPTION 'Bàn đã đóng, không sửa được nữa';
  END IF;
  IF char_length(v_name) > 60 THEN
    RAISE EXCEPTION 'Tên khách tối đa 60 ký tự';
  END IF;
  IF char_length(v_note) > 200 THEN
    RAISE EXCEPTION 'Ghi chú tối đa 200 ký tự';
  END IF;

  -- Không đụng last_activity_at: sửa ghi chú không phải là khách còn hoạt động.
  UPDATE public.table_sessions
     SET customer_name = CASE WHEN p_customer_name IS NULL THEN customer_name ELSE NULLIF(v_name, '') END,
         note = CASE WHEN p_note IS NULL THEN note ELSE NULLIF(v_note, '') END
   WHERE id = p_session_id;

  RETURN jsonb_build_object('ok', true);
END
$function$;

REVOKE ALL ON FUNCTION public.set_session_info(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_session_info(uuid, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
