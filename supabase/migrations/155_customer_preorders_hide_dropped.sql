-- 155: khách không còn thấy món đặt trước mà quán ĐÃ BỎ (pos_cancel_reservation_preorder, mig 153).
--
-- Mini App vẽ mọi đơn hàm này trả về dưới dòng "Món đã chốt". Chỉ ẩn đơn bị bỏ riêng (có mutation 'cancel'); đơn huỷ theo
-- cả đặt bàn (khách huỷ, không đến) không ghi mutation nên vẫn trả như cũ.
--
-- Vá tại chỗ trên bản đang chạy; lệch neo thì RAISE. Không chạy lại file này.
BEGIN;
DO $mig155$
DECLARE
  v_def text := pg_get_functiondef('public.get_customer_reservation_preorders(uuid,text)'::regprocedure);
  v_anchor text := 'o.order_source=''reservation_preorder''';
BEGIN
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'mig 155: không thấy đúng một chuỗi neo trong get_customer_reservation_preorders';
  END IF;
  IF position('mig 155' IN v_def) > 0 THEN RAISE EXCEPTION 'mig 155: đã áp'; END IF;
  EXECUTE replace(v_def, v_anchor, v_anchor
    || ' /* mig 155 */ AND NOT EXISTS (SELECT 1 FROM public.reservation_preorder_mutations m WHERE m.order_id=o.id AND m.action=''cancel'')');
END
$mig155$;
COMMIT;
