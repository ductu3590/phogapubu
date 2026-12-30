-- GỠ mig 171 rồi 170 (lớp đọc mới, Đợt 1). KHÔNG phải migration, chỉ chạy khi anh Tú duyệt quay lui.
-- Trước khi chạy: đưa bản web cũ lên lại. Lỡ web mới còn mở thì nó tự chuyển sang tải đầy đủ mỗi 10 giây.
-- Không đụng đơn, tiền, bàn: chỉ bỏ trigger báo tin, bảng store_changes và trả list_open_table_sessions về thân cũ.
-- Đã diễn tập: bash scripts/thu-tai/dien-tap-len-that.sh

BEGIN;
SET LOCAL lock_timeout = '3s'; -- bỏ trigger cần khoá bảng; chờ quá 3 giây thì bỏ cả, chạy lại sau

-- 171: dựng lại list_open_table_sessions từ thân read_open_sessions, ngược đúng ba chỗ đã thay.
DO $gd$
DECLARE
  v_def   text := pg_get_functiondef('public.read_open_sessions(uuid,uuid[])'::regprocedure);
  v_pair  text[];
  v_count integer;
BEGIN
  FOREACH v_pair SLICE 1 IN ARRAY ARRAY[
    ['public.read_open_sessions(p_store_id uuid, p_session_ids uuid[] DEFAULT NULL::uuid[])',
     'public.list_open_table_sessions(p_store_id uuid)'],
    ['-- mig 171: phiên hết hạn do pos_changes_since và list_open_table_sessions dọn',
     'PERFORM public.expire_stale_table_sessions(p_store_id);'],
    ['WHERE s.store_id = p_store_id AND (p_session_ids IS NULL OR s.id = ANY (p_session_ids))',
     'WHERE s.store_id = p_store_id']
  ] LOOP
    v_count := (length(v_def) - length(replace(v_def, v_pair[1], ''))) / length(v_pair[1]);
    IF v_count <> 1 THEN
      RAISE EXCEPTION 'gỡ 171: neo "%" khớp % lần (cần đúng 1), không gỡ', v_pair[1], v_count;
    END IF;
    v_def := replace(v_def, v_pair[1], v_pair[2]);
  END LOOP;
  EXECUTE v_def;
END
$gd$;
DROP FUNCTION public.read_open_sessions(uuid, uuid[]);

-- 170
DO $gd$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT tgrelid::regclass AS bang FROM pg_trigger WHERE tgname = 'zz_bao_doi' LOOP
    EXECUTE format('DROP TRIGGER zz_bao_doi ON %s', r.bang);
  END LOOP;
END
$gd$;
DROP POLICY IF EXISTS nghe_kenh_quan ON realtime.messages;
DROP FUNCTION public.pos_changes_since(uuid, jsonb);
DROP FUNCTION public.store_change_trigger();
DROP FUNCTION public.mark_store_change(uuid, text, uuid);
DROP TABLE public.store_changes;
COMMIT;

NOTIFY pgrst, 'reload schema';
