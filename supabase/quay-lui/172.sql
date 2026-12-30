-- GỠ mig 172 (xác nhận món đã ra). KHÔNG phải migration, chỉ chạy khi anh Tú duyệt quay lui.
-- Web mới vẫn chạy được sau khi gỡ: thiếu `served_at` thì màn nhân viên tự ẩn nút. Mất dữ liệu "món đã ra", không đụng tiền.

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $gd$
DECLARE
  v_def   text := pg_get_functiondef('public.read_open_sessions(uuid,uuid[])'::regprocedure);
  v_added text := $n$'served_at', CASE WHEN oi.served_quantity >= oi.quantity THEN oi.served_at END,
                   'served_by_name', CASE WHEN oi.served_quantity >= oi.quantity THEN public.operator_display_name(oi.served_by) END,
                   $n$;
BEGIN
  IF (length(v_def) - length(replace(v_def, v_added, ''))) <> length(v_added) THEN
    RAISE EXCEPTION 'gỡ 172: thân read_open_sessions đã khác, không gỡ';
  END IF;
  EXECUTE replace(v_def, v_added, '');
END
$gd$;

DROP FUNCTION public.set_item_served(uuid, boolean);
ALTER TABLE public.order_items DROP COLUMN served_quantity, DROP COLUMN served_at, DROP COLUMN served_by;

COMMIT;

NOTIFY pgrst, 'reload schema';
