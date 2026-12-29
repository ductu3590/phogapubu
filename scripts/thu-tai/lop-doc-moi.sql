-- LỚP ĐỌC MỚI — BẢN MẪU để thử tải trong Docker. KHÔNG phải migration, không áp lên máy chủ thật.
-- Thiết kế: docs/superpowers/specs/2026-12-29-lop-doc-moi-design.md
--
-- Ý chính: mỗi giao dịch đổi dữ liệu của quán ghi MỘT dòng "vừa đổi cái gì" + bắn MỘT tín hiệu ngắn. Màn hình
-- nghe tín hiệu rồi chỉ tải lại đúng phần đổi. Mất tín hiệu thì hỏi pos_changes_since: "từ lần trước có gì đổi?".
BEGIN;

CREATE TABLE public.store_changes (
  id       bigint GENERATED ALWAYS AS IDENTITY,
  store_id uuid NOT NULL,
  xid      xid8 NOT NULL DEFAULT pg_current_xact_id(),
  topic    text NOT NULL,
  key      uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000',
  at       timestamptz NOT NULL DEFAULT now(),
  -- xid trong khoá: hai giao dịch khác nhau không bao giờ chờ nhau ở đây (không đếm số vào một dòng chung).
  PRIMARY KEY (store_id, xid, topic, key)
);
ALTER TABLE public.store_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_changes FROM PUBLIC, anon, authenticated;

-- Ghi nhận + báo. Lỗi ở đây KHÔNG được làm hỏng đơn / tiền: nuốt lỗi, màn hình còn lưới tải lại định kỳ.
CREATE FUNCTION public.mark_store_change(p_store uuid, p_topic text, p_key uuid DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_id bigint; v_key uuid := COALESCE(p_key, '00000000-0000-0000-0000-000000000000');
BEGIN
  IF p_store IS NULL THEN RETURN; END IF;
  INSERT INTO store_changes(store_id, topic, key) VALUES (p_store, p_topic, v_key)
    ON CONFLICT DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NOT NULL THEN
    PERFORM realtime.send(jsonb_build_object('i', v_id, 't', p_topic, 'k', v_key), 'doi', 'quan:' || p_store, true);
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'mark_store_change: %', SQLERRM;
END $$;
REVOKE ALL ON FUNCTION public.mark_store_change(uuid, text, uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.store_change_trigger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r jsonb; v_store uuid; v_session uuid;
BEGIN
  -- Dòng cũ lẫn dòng mới: đơn chuyển từ phiên này sang phiên kia thì cả hai phiên đều đổi.
  FOR r IN SELECT x FROM (VALUES (CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END),
                                 (CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END)) v(x) WHERE x IS NOT NULL LOOP
    CASE TG_TABLE_NAME
      WHEN 'orders' THEN
        IF r ->> 'session_id' IS NOT NULL THEN PERFORM mark_store_change((r ->> 'store_id')::uuid, 'phien', (r ->> 'session_id')::uuid); END IF;
        IF r ->> 'order_source' = 'reservation_preorder' THEN PERFORM mark_store_change((r ->> 'store_id')::uuid, 'dat_mon'); END IF;
      WHEN 'order_items' THEN
        SELECT store_id, session_id INTO v_store, v_session FROM orders WHERE id = (r ->> 'order_id')::uuid;
        IF v_session IS NOT NULL THEN PERFORM mark_store_change(v_store, 'phien', v_session); END IF;
      WHEN 'order_item_quantity_changes' THEN
        SELECT o.store_id, o.session_id INTO v_store, v_session FROM order_items i JOIN orders o ON o.id = i.order_id
         WHERE i.id = (r ->> 'order_item_id')::uuid;
        IF v_session IS NOT NULL THEN PERFORM mark_store_change(v_store, 'phien', v_session); END IF;
      WHEN 'table_sessions' THEN PERFORM mark_store_change((r ->> 'store_id')::uuid, 'phien', (r ->> 'id')::uuid);
      WHEN 'session_tables' THEN
        SELECT store_id INTO v_store FROM table_sessions WHERE id = (r ->> 'session_id')::uuid;
        PERFORM mark_store_change(v_store, 'phien', (r ->> 'session_id')::uuid);
      WHEN 'reservations' THEN
        PERFORM mark_store_change((r ->> 'store_id')::uuid, 'dat_ban');
        IF r ->> 'session_id' IS NOT NULL THEN PERFORM mark_store_change((r ->> 'store_id')::uuid, 'phien', (r ->> 'session_id')::uuid); END IF;
      ELSE PERFORM mark_store_change((r ->> 'store_id')::uuid, TG_ARGV[0]);
    END CASE;
  END LOOP;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'store_change_trigger %: %', TG_TABLE_NAME, SQLERRM; RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.store_change_trigger() FROM PUBLIC, anon, authenticated;

DO $$ DECLARE t text[]; BEGIN
  FOREACH t SLICE 1 IN ARRAY ARRAY[
    ['orders',''],['order_items',''],['order_item_quantity_changes',''],['table_sessions',''],['session_tables',''],['reservations',''],
    ['service_requests','goi'],['reservation_customer_call_tasks','dat_ban'],['cash_shifts','ca'],['print_jobs','in'],
    ['menu_items','thuc_don'],['menu_categories','thuc_don'],['tables','so_do'],['table_areas','so_do'],['store_workflow_settings','so_do']] LOOP
    EXECUTE format('CREATE TRIGGER zz_bao_doi AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.store_change_trigger(%L)', t[1], t[2]);
  END LOOP;
END $$;

-- Chỉ người của đúng quán nghe được kênh của quán đó.
CREATE POLICY nghe_kenh_quan ON realtime.messages FOR SELECT TO authenticated USING (
  extension = 'broadcast' AND CASE WHEN realtime.topic() ~ '^quan:[0-9a-f-]{36}$'
    THEN public.is_store_scoped_operator(substr(realtime.topic(), 6)::uuid) ELSE false END);

-- "Từ con trỏ trước tới giờ có gì đổi?" Con trỏ là mốc giao dịch (xmin của ảnh chụp), không phải số thứ tự: đơn
-- ghi trước mà chốt sau vẫn không bị lọt. Có thể trả lại dòng đã biết → màn hình bỏ qua theo id.
CREATE FUNCTION public.pos_changes_since(p_store_id uuid, p_cursor jsonb DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_next jsonb; v_rows jsonb;
BEGIN
  IF NOT public.is_store_scoped_operator(p_store_id) THEN RAISE EXCEPTION 'Không có quyền'; END IF;
  PERFORM public.expire_stale_table_sessions(p_store_id);
  IF random() < 0.01 THEN DELETE FROM store_changes WHERE store_id = p_store_id AND at < now() - interval '2 hours'; END IF;
  v_next := jsonb_build_object('x', pg_snapshot_xmin(pg_current_snapshot())::text, 'at', now());
  IF p_cursor IS NULL OR (p_cursor ->> 'at')::timestamptz < now() - interval '1 hour' THEN
    RETURN jsonb_build_object('cursor', v_next, 'reload', true);
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('i', id, 't', topic, 'k', key)), '[]') INTO v_rows
    FROM store_changes WHERE store_id = p_store_id AND xid >= (p_cursor ->> 'x')::xid8;
  RETURN jsonb_build_object('cursor', v_next, 'reload', false, 'changes', v_rows);
END $$;
REVOKE ALL ON FUNCTION public.pos_changes_since(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pos_changes_since(uuid, jsonb) TO authenticated;

-- Đọc đúng những phiên vừa đổi. Sinh từ THÂN HÀM ĐANG CHẠY nên bill trả ra giống từng chữ; chỉ thêm bộ lọc và
-- bỏ việc dọn phiên hết hạn khỏi lượt đọc (pos_changes_since làm).
DO $$ DECLARE d text; n text; BEGIN
  d := pg_get_functiondef('public.list_open_table_sessions(uuid)'::regprocedure);
  n := replace(d, 'public.list_open_table_sessions(p_store_id uuid)', 'public.read_open_sessions(p_store_id uuid, p_session_ids uuid[] DEFAULT NULL::uuid[])');
  IF n = d THEN RAISE EXCEPTION 'không thấy chữ ký'; END IF; d := n;
  n := replace(d, 'PERFORM public.expire_stale_table_sessions(p_store_id);', '');
  IF n = d THEN RAISE EXCEPTION 'không thấy lệnh dọn phiên'; END IF; d := n;
  n := replace(d, 'WHERE s.store_id = p_store_id', 'WHERE s.store_id = p_store_id AND (p_session_ids IS NULL OR s.id = ANY (p_session_ids))');
  IF n = d THEN RAISE EXCEPTION 'không thấy bộ lọc quán'; END IF;
  EXECUTE n;
END $$;
REVOKE ALL ON FUNCTION public.read_open_sessions(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.read_open_sessions(uuid, uuid[]) TO authenticated;
COMMIT;
