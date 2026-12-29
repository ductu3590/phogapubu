-- Mig 170: lớp đọc mới — cơ sở dữ liệu tự báo "quán này vừa đổi cái gì", để POS và màn nhân viên chỉ đọc lại phần đó.
-- Thiết kế: docs/superpowers/specs/2026-12-29-lop-doc-moi-design.md
--   • store_changes: mỗi giao dịch một dòng cho mỗi (chủ đề, khoá). Không ai đọc thẳng, chỉ qua pos_changes_since.
--   • zz_bao_doi: trigger trên mọi bảng mà POS / màn nhân viên hiển thị. Bảng mới hiện lên các màn đó PHẢI gắn thêm
--     trigger này, không thì màn hình chỉ thấy sau tối đa 5 phút.
--   • Kênh riêng `quan:<store_id>`, sự kiện `doi`, gói tin {i: id dòng, t: chủ đề, k: khoá}.
-- Chủ đề: phien (khoá = phiên), don (đơn KHÔNG gắn phiên, khoá = đơn), goi, dat_ban, dat_mon, ca, in, thuc_don, so_do.
--
-- Chỉ thêm, web cũ chạy như thường. Lỗi ở đây KHÔNG được làm hỏng đơn / tiền: mọi hàm báo đều nuốt lỗi thành WARNING.
-- ⚠️ Không đếm số vào một dòng chung của quán: hai đơn cùng lúc sẽ chờ nhau và khoá chéo với RPC thu tiền.

BEGIN;
-- Gắn trigger cần khoá bảng tới lúc COMMIT. Chờ quá 3 giây thì bỏ cả mig rồi chạy lại, không để lượt ghi đơn xếp hàng.
SET LOCAL lock_timeout = '3s';

CREATE TABLE public.store_changes (
  id       bigint GENERATED ALWAYS AS IDENTITY,
  store_id uuid NOT NULL,
  xid      xid8 NOT NULL DEFAULT pg_current_xact_id(),
  topic    text NOT NULL,
  key      uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000',
  at       timestamptz NOT NULL DEFAULT now(),
  -- xid trong khoá: hai giao dịch khác nhau không bao giờ chờ nhau ở đây; một giao dịch đổi 5 món chỉ để lại một dòng.
  PRIMARY KEY (store_id, xid, topic, key)
);
ALTER TABLE public.store_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_changes FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.mark_store_change(p_store uuid, p_topic text, p_key uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_id  bigint;
  v_key uuid := COALESCE(p_key, '00000000-0000-0000-0000-000000000000');
BEGIN
  IF p_store IS NULL THEN RETURN; END IF;
  INSERT INTO public.store_changes(store_id, topic, key) VALUES (p_store, p_topic, v_key)
    ON CONFLICT DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NULL THEN RETURN; END IF;
  BEGIN
    PERFORM realtime.send(jsonb_build_object('i', v_id, 't', p_topic, 'k', v_key), 'doi', 'quan:' || p_store, true);
  EXCEPTION WHEN OTHERS THEN
    -- Tín hiệu hỏng thì giữ dòng: lượt hỏi pos_changes_since kế tiếp vẫn thấy.
    RAISE WARNING 'mark_store_change (tín hiệu): %', SQLERRM;
  END;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'mark_store_change: %', SQLERRM;
END
$function$;
REVOKE ALL ON FUNCTION public.mark_store_change(uuid, text, uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.store_change_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_old   jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  v_new   jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  r       jsonb;
  v_store uuid;
  v_order uuid;
  o       record;
BEGIN
  IF v_old = v_new THEN RETURN NULL; END IF; -- ghi lại y như cũ
  -- Phiếu in trôi chảy (xếp hàng → in → xong) không hiện gì trên POS; chỉ phiếu lỗi mới hiện.
  IF TG_TABLE_NAME = 'print_jobs'
    AND COALESCE(v_old ->> 'status', '') NOT IN ('failed', 'expired')
    AND COALESCE(v_new ->> 'status', '') NOT IN ('failed', 'expired') THEN
    RETURN NULL;
  END IF;

  -- Cả dòng cũ lẫn dòng mới: đơn dời từ phiên này sang phiên kia thì hai phiên cùng đổi.
  FOR r IN SELECT x FROM (VALUES (v_old), (v_new)) v(x) WHERE x IS NOT NULL LOOP
    CASE TG_TABLE_NAME
      WHEN 'orders', 'order_items', 'order_item_quantity_changes', 'order_item_void_requests' THEN
        IF TG_TABLE_NAME = 'orders' THEN
          SELECT (r ->> 'id')::uuid AS id, (r ->> 'store_id')::uuid AS store_id, (r ->> 'session_id')::uuid AS session_id,
                 r ->> 'order_source' AS order_source INTO o;
        ELSE
          v_order := (r ->> 'order_id')::uuid;
          SELECT x.id, x.store_id, x.session_id, x.order_source INTO o FROM public.orders x WHERE x.id = v_order;
        END IF;
        IF o.session_id IS NOT NULL THEN
          PERFORM public.mark_store_change(o.store_id, 'phien', o.session_id);
        ELSE
          PERFORM public.mark_store_change(o.store_id, 'don', o.id);
        END IF;
        IF o.order_source = 'reservation_preorder' THEN PERFORM public.mark_store_change(o.store_id, 'dat_mon'); END IF;
      WHEN 'table_sessions' THEN
        PERFORM public.mark_store_change((r ->> 'store_id')::uuid, 'phien', (r ->> 'id')::uuid);
        -- Hàng đợi đặt bàn hiện "khách đã về" theo trạng thái phiên.
        IF TG_OP = 'UPDATE' AND v_old ->> 'status' IS DISTINCT FROM v_new ->> 'status'
          AND EXISTS (SELECT 1 FROM public.reservations b WHERE b.store_id = (r ->> 'store_id')::uuid AND b.session_id = (r ->> 'id')::uuid) THEN
          PERFORM public.mark_store_change((r ->> 'store_id')::uuid, 'dat_ban');
        END IF;
      WHEN 'session_tables' THEN
        SELECT s.store_id INTO v_store FROM public.table_sessions s WHERE s.id = (r ->> 'session_id')::uuid;
        PERFORM public.mark_store_change(v_store, 'phien', (r ->> 'session_id')::uuid);
      WHEN 'reservations' THEN
        PERFORM public.mark_store_change((r ->> 'store_id')::uuid, 'dat_ban');
        IF r ->> 'session_id' IS NOT NULL THEN -- tên khách, số người hiện trên bill
          PERFORM public.mark_store_change((r ->> 'store_id')::uuid, 'phien', (r ->> 'session_id')::uuid);
        END IF;
      WHEN 'stores' THEN
        PERFORM public.mark_store_change((r ->> 'id')::uuid, 'so_do');
      ELSE
        PERFORM public.mark_store_change((r ->> 'store_id')::uuid, TG_ARGV[0]);
    END CASE;
  END LOOP;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'store_change_trigger %: %', TG_TABLE_NAME, SQLERRM;
  RETURN NULL;
END
$function$;
REVOKE ALL ON FUNCTION public.store_change_trigger() FROM PUBLIC, anon, authenticated;

DO $mig$
DECLARE
  t text[];
BEGIN
  FOREACH t SLICE 1 IN ARRAY ARRAY[
    ['orders', ''], ['order_items', ''], ['order_item_quantity_changes', ''], ['order_item_void_requests', ''],
    ['table_sessions', ''], ['session_tables', ''], ['reservations', ''],
    ['reservation_tables', 'dat_ban'], ['reservation_customer_call_tasks', 'dat_ban'],
    ['reservation_preorder_revisions', 'dat_mon'], ['reservation_preorder_print_jobs', 'dat_mon'],
    ['service_requests', 'goi'], ['cash_shifts', 'ca'], ['cash_book_entries', 'ca'], ['print_jobs', 'in'],
    ['menu_items', 'thuc_don'], ['menu_categories', 'thuc_don'],
    ['tables', 'so_do'], ['table_areas', 'so_do'], ['store_workflow_settings', 'so_do'], ['stores', '']
  ] LOOP
    EXECUTE format('CREATE TRIGGER zz_bao_doi AFTER INSERT OR UPDATE OR DELETE ON public.%I
                    FOR EACH ROW EXECUTE FUNCTION public.store_change_trigger(%L)', t[1], t[2]);
  END LOOP;

  -- Chỉ người của đúng quán nghe được kênh của quán đó. Bộ test race dùng Postgres trần, chưa có bảng của Realtime.
  IF to_regclass('realtime.messages') IS NULL THEN
    RAISE WARNING 'mig 170: không có realtime.messages, bỏ qua luật nghe kênh — trên máy chủ thật là LỖI';
  ELSE
    CREATE POLICY nghe_kenh_quan ON realtime.messages FOR SELECT TO authenticated USING (
      extension = 'broadcast'
      AND CASE WHEN (SELECT realtime.topic()) ~ '^quan:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
            THEN public.is_store_scoped_operator(substr((SELECT realtime.topic()), 6)::uuid) ELSE false END);
  END IF;
END
$mig$;

-- "Từ con trỏ trước tới giờ có gì đổi?" Con trỏ là mốc giao dịch (xmin của ảnh chụp), không phải số thứ tự: đơn ghi
-- trước mà chốt sau vẫn không bị lọt. Có thể trả lại dòng đã biết → màn hình bỏ qua theo id.
CREATE FUNCTION public.pos_changes_since(p_store_id uuid, p_cursor jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_next jsonb;
  v_rows jsonb;
BEGIN
  IF NOT public.is_store_scoped_operator(p_store_id) THEN
    RAISE EXCEPTION 'Không có quyền';
  END IF;
  PERFORM public.expire_stale_table_sessions(p_store_id);
  IF random() < 0.01 THEN
    DELETE FROM public.store_changes WHERE store_id = p_store_id AND at < now() - interval '2 hours';
  END IF;

  v_next := jsonb_build_object('x', pg_snapshot_xmin(pg_current_snapshot())::text, 'at', now());
  IF p_cursor IS NULL OR (p_cursor ->> 'at')::timestamptz < now() - interval '1 hour' THEN
    RETURN jsonb_build_object('cursor', v_next, 'reload', true);
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('i', c.id, 't', c.topic, 'k', c.key) ORDER BY c.id), '[]'::jsonb)
    INTO v_rows
    FROM public.store_changes c
   WHERE c.store_id = p_store_id AND c.xid >= (p_cursor ->> 'x')::xid8;
  RETURN jsonb_build_object('cursor', v_next, 'reload', false, 'changes', v_rows);
END
$function$;
REVOKE ALL ON FUNCTION public.pos_changes_since(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pos_changes_since(uuid, jsonb) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
