-- 174: nhân viên xem khách đặt hôm nay và món đã đặt trước, TRƯỚC khi thu ngân bấm "Khách đã đến", để chuẩn bị
-- nước chấm, đồ kèm (Yên Garden xin 2027-01-01).
--
-- Chỉ ĐỌC, chỉ thêm một hàm mới: list_reservation_preorder_queue (mig 069/086) vẫn chỉ cho vai POS vì có SĐT khách và
-- tiền. Hàm này cho mọi người đang làm của đúng quán, KHÔNG trả số điện thoại, KHÔNG trả giá.
-- "Hôm nay" theo ngày kinh doanh của quán (mig 111). Khách trễ vẫn còn trong danh sách tới khi POS xử lý.
--   kitchen: sent    = bản món hiện tại đã in phiếu
--            changed = đã in nhưng sau đó có sửa món, bản mới chưa in
--            waiting = chưa in lần nào; null = khách chưa chọn món
BEGIN;
CREATE FUNCTION public.list_staff_preorders_today(p_store_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF NOT public.is_store_scoped_operator(p_store_id) THEN
    RAISE EXCEPTION 'Không có quyền xem khách đặt trước của quán này';
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'reservation_id', r.id,
      'customer_name', r.customer_name,
      'party_size', r.party_size,
      'arrival_at', r.arrival_at,
      'note', r.note,
      'table_numbers', COALESCE((
        SELECT jsonb_agg(t.table_number ORDER BY t.table_number)
          FROM public.reservation_tables rt
          JOIN public.tables t ON t.id = rt.table_id AND t.store_id = rt.store_id
         WHERE rt.reservation_id = r.id AND rt.released_at IS NULL), '[]'::jsonb),
      'kitchen', CASE
        WHEN o.id IS NULL THEN NULL
        WHEN EXISTS (SELECT 1 FROM public.reservation_preorder_print_jobs j WHERE j.order_id = o.id AND j.revision = o.preorder_revision) THEN 'sent'
        WHEN EXISTS (SELECT 1 FROM public.reservation_preorder_print_jobs j WHERE j.order_id = o.id) THEN 'changed'
        ELSE 'waiting' END,
      'order_note', v.note,
      'items', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'name', i ->> 'name',
          'quantity', (i ->> 'quantity')::int,
          'note', i ->> 'note',
          'toppings', COALESCE((
            SELECT jsonb_agg(tp ->> 'name')
              FROM jsonb_array_elements(CASE WHEN jsonb_typeof(i -> 'toppings') = 'array' THEN i -> 'toppings' ELSE '[]'::jsonb END) tp), '[]'::jsonb)
        ) ORDER BY n)
          FROM jsonb_array_elements(v.items_snapshot) WITH ORDINALITY x(i, n)), '[]'::jsonb)
    ) ORDER BY r.arrival_at, r.id)
      FROM public.reservations r
      LEFT JOIN LATERAL (
        SELECT x.id, x.preorder_revision
          FROM public.orders x
         WHERE x.store_id = r.store_id AND x.reservation_id = r.id AND x.order_source = 'reservation_preorder'
           AND x.status NOT IN ('cancelled', 'paid')
         ORDER BY x.created_at DESC
         LIMIT 1) o ON true
      LEFT JOIN public.reservation_preorder_revisions v ON v.order_id = o.id AND v.revision = o.preorder_revision
     WHERE r.store_id = p_store_id
       AND r.status = 'confirmed'
       AND r.session_id IS NULL
       AND r.arrival_at BETWEEN now() - interval '24 hours' AND now() + interval '24 hours'
       AND public.business_date_of(p_store_id, r.arrival_at) = public.current_business_date(p_store_id)
  ), '[]'::jsonb);
END
$function$;

REVOKE ALL ON FUNCTION public.list_staff_preorders_today(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_staff_preorders_today(uuid) TO authenticated;
COMMIT;

NOTIFY pgrst, 'reload schema';
