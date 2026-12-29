-- Mig 171: read_open_sessions(quán, các phiên) — đọc bill của đúng những phiên vừa đổi. Cần mig 166 và 170.
-- Thân hàm sinh từ list_open_table_sessions ĐANG CHẠY nên bill trả ra giống từng chữ; chỉ thêm bộ lọc phiên và bỏ việc
-- dọn phiên hết hạn khỏi lượt đọc. list_open_table_sessions từ nay là VỎ: dọn phiên hết hạn rồi gọi read_open_sessions.
--
-- ⚠️ Từ mig này trở đi muốn thêm trường vào bill thì vá read_open_sessions, KHÔNG vá list_open_table_sessions.
-- Không khớp neo thì RAISE, không đổi gì.

DO $mig$
DECLARE
  v_def   text := pg_get_functiondef('public.list_open_table_sessions(uuid)'::regprocedure);
  v_pair  text[];
  v_count integer;
BEGIN
  IF position('read_open_sessions' in v_def) > 0 THEN
    RAISE EXCEPTION 'mig 171: list_open_table_sessions đã là vỏ rồi';
  END IF;
  IF position('order_item_void_requests' in v_def) = 0 THEN
    RAISE EXCEPTION 'mig 171: thiếu void_request — áp mig 166 trước';
  END IF;
  FOREACH v_pair SLICE 1 IN ARRAY ARRAY[
    ['public.list_open_table_sessions(p_store_id uuid)',
     'public.read_open_sessions(p_store_id uuid, p_session_ids uuid[] DEFAULT NULL::uuid[])'],
    ['PERFORM public.expire_stale_table_sessions(p_store_id);',
     '-- mig 171: phiên hết hạn do pos_changes_since và list_open_table_sessions dọn'],
    ['WHERE s.store_id = p_store_id',
     'WHERE s.store_id = p_store_id AND (p_session_ids IS NULL OR s.id = ANY (p_session_ids))']
  ] LOOP
    v_count := (length(v_def) - length(replace(v_def, v_pair[1], ''))) / length(v_pair[1]);
    IF v_count <> 1 THEN
      RAISE EXCEPTION 'mig 171: neo "%" khớp % lần (cần đúng 1) — thân hàm đã khác, không vá', v_pair[1], v_count;
    END IF;
    v_def := replace(v_def, v_pair[1], v_pair[2]);
  END LOOP;
  EXECUTE v_def;
END
$mig$;

REVOKE ALL ON FUNCTION public.read_open_sessions(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.read_open_sessions(uuid, uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_open_table_sessions(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF NOT public.is_store_scoped_operator(p_store_id) THEN
    RAISE EXCEPTION 'Không có quyền';
  END IF;
  PERFORM public.expire_stale_table_sessions(p_store_id);
  RETURN public.read_open_sessions(p_store_id, NULL);
END
$function$;

NOTIFY pgrst, 'reload schema';
