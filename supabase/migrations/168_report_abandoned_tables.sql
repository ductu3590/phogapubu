-- 168_report_abandoned_tables.sql — Báo cáo "Bàn đã bỏ" (chỉ đọc) cho /admin/reports, spec YG sau cài đặt mục 4.9.
--
-- 1) Phạm vi: phiên close_reason = 'staff_reset' có GIỜ BỎ (closed_at) trong kỳ ngày kinh doanh (report_period_bounds).
-- 2) Lượt món: mọi đơn CHƯA thu tiền của phiên, kể cả đơn bếp đang làm (bỏ bàn chỉ huỷ đơn pending / confirmed), trừ
--    lượt đã bị từ chối trước đó (rejected_at). Phiên không có dòng món nào (mở nhầm) không hiện; phiên mà mọi món đã
--    bỏ riêng vẫn hiện.
-- 3) Đây là tiền KHÔNG thu: không cộng vào báo cáo doanh thu nào.
-- 4) Tên người theo operator_display_name (mig 156): không bao giờ rơi về email. Khách tự gọi → null.
-- Chỉ thêm hàm mới (CREATE FUNCTION, không OR REPLACE), không vá hàm đang chạy.
-- 5) orders[].turn_no = số lượt như POS / Mini App / phiếu in (orderRound): theo giờ tạo trên MỌI đơn của phiên, kể cả
--    đơn bị từ chối và đơn đã thu; ghi tay (pos) và món đặt trước (reservation_preorder) không mang số (null).
-- Lưu ý khi đọc JSON:
-- - Món trong một lượt xếp theo id của dòng món, KHÔNG phải theo thứ tự gọi.
-- - Tiền từng món chưa trừ giảm giá nên tổng tiền món có thể lệch 'amount' của lượt (total_amount).

DO $pre$
BEGIN
  IF to_regprocedure('public.report_period_bounds(uuid,date,date)') IS NULL
     OR to_regprocedure('public.report_line_unit_price(integer,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'mig 168: thiếu hàm báo cáo của mig 117';
  END IF;
  IF to_regprocedure('public.operator_display_name(uuid)') IS NULL THEN
    RAISE EXCEPTION 'mig 168: thiếu hàm operator_display_name(uuid) (mig 156)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'table_sessions' AND column_name = 'customer_name') THEN
    RAISE EXCEPTION 'mig 168: thiếu cột table_sessions.customer_name (mig 159)';
  END IF;
END
$pre$;

CREATE FUNCTION public.report_abandoned_tables(p_store_id uuid, p_from date, p_to date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_from timestamptz;
  v_to   timestamptz;
BEGIN
  IF p_store_id IS NULL OR p_from IS NULL OR p_to IS NULL THEN
    RAISE EXCEPTION 'Thiếu quán hoặc kỳ';
  END IF;
  IF NOT public.is_store_pos_operator(p_store_id) THEN
    RAISE EXCEPTION 'Không có quyền xem báo cáo quán này';
  END IF;
  SELECT b.period_from, b.period_to INTO v_from, v_to FROM public.report_period_bounds(p_store_id, p_from, p_to) b;

  RETURN (
    WITH s AS (
      SELECT ts.id, ts.opened_at, ts.closed_at, ts.closed_by, ts.customer_name
      FROM public.table_sessions ts
      WHERE ts.store_id = p_store_id
        AND ts.close_reason = 'staff_reset'
        AND ts.closed_at >= v_from AND ts.closed_at < v_to
    ),
    o AS (
      SELECT od.id, od.session_id, od.created_at, od.created_by, od.order_source, od.total_amount::bigint AS amount
      FROM s
      JOIN public.orders od ON od.session_id = s.id
      WHERE od.store_id = p_store_id
        AND od.payment_received_at IS NULL
        AND od.rejected_at IS NULL
    ),
    -- Số lượt: đánh trên mọi đơn của phiên (không chỉ đơn hiện trong báo cáo), hoà giờ thì theo id.
    n AS (
      SELECT od.id, row_number() OVER (PARTITION BY od.session_id ORDER BY od.created_at, od.id)::integer AS turn_no
      FROM s
      JOIN public.orders od ON od.session_id = s.id
      WHERE od.store_id = p_store_id
        AND od.order_source IS DISTINCT FROM 'pos'
        AND od.order_source IS DISTINCT FROM 'reservation_preorder'
    ),
    -- Mỗi đơn: danh sách món. Món đã bỏ riêng / món tặng tiền 0; món đã bỏ không đếm vào số lượng.
    l AS (
      SELECT oi.order_id,
             COALESCE(SUM(oi.quantity) FILTER (WHERE oi.void_type IS DISTINCT FROM 'cancelled'), 0)::bigint AS items_qty,
             jsonb_agg(jsonb_build_object(
               'name', oi.item_name,
               'toppings', COALESCE((
                 SELECT jsonb_agg(t.e->>'name' ORDER BY t.n)
                 FROM jsonb_array_elements(COALESCE(oi.selected_toppings, '[]'::jsonb)) WITH ORDINALITY t(e, n)
               ), '[]'::jsonb),
               'quantity', oi.quantity,
               'amount', CASE WHEN oi.void_type IS NULL
                              THEN public.report_line_unit_price(oi.item_price, oi.selected_toppings) * oi.quantity
                              ELSE 0 END,
               'voided', COALESCE(oi.void_type = 'cancelled', false),
               'gift', COALESCE(oi.void_type = 'gift', false)
             ) ORDER BY oi.id) AS items
      FROM o
      JOIN public.order_items oi ON oi.order_id = o.id
      GROUP BY oi.order_id
    ),
    -- Gom theo phiên. HAVING: phiên không có dòng món nào thì không hiện.
    g AS (
      SELECT o.session_id,
             array_agg(o.id) AS order_ids,
             SUM(o.amount)::bigint AS amount,
             COALESCE(SUM(l.items_qty), 0)::bigint AS items_qty,
             jsonb_agg(jsonb_build_object(
               'created_at', o.created_at,
               'created_by_name', public.operator_display_name(o.created_by),
               'order_source', o.order_source,
               'turn_no', n.turn_no,
               'amount', o.amount,
               'items', COALESCE(l.items, '[]'::jsonb)
             ) ORDER BY o.created_at, o.id) AS orders
      FROM o
      LEFT JOIN l ON l.order_id = o.id
      LEFT JOIN n ON n.id = o.id
      GROUP BY o.session_id
      HAVING COUNT(l.order_id) > 0
    )
    SELECT jsonb_build_object(
      'from', p_from, 'to', p_to, 'period_from', v_from, 'period_to', v_to,
      'totals', jsonb_build_object(
        'tables', COUNT(*),
        'items_qty', COALESCE(SUM(g.items_qty), 0),
        'amount', COALESCE(SUM(g.amount), 0)),
      'rows', COALESCE(jsonb_agg(jsonb_build_object(
        'session_id', s.id,
        'closed_at', s.closed_at,
        'opened_at', s.opened_at,
        'table_label', public.bills_report_table_label(ARRAY[s.id], g.order_ids, 'dine_in'),
        -- Tên gõ tay trước, không có thì tên trong đặt bàn (giống mig 162).
        'customer_name', COALESCE(
          NULLIF(btrim(s.customer_name), ''),
          (SELECT NULLIF(btrim(r.customer_name), '') FROM public.reservations r
            WHERE r.session_id = s.id ORDER BY r.arrived_at NULLS LAST LIMIT 1)),
        'closed_by_name', public.operator_display_name(s.closed_by),
        'items_qty', g.items_qty,
        'amount', g.amount,
        'orders', g.orders
      ) ORDER BY s.closed_at DESC, s.id), '[]'::jsonb))
    FROM s
    JOIN g ON g.session_id = s.id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.report_abandoned_tables(uuid, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.report_abandoned_tables(uuid, date, date) TO authenticated;

NOTIFY pgrst, 'reload schema';
