-- 175: Đổi chỗ khách đặt bàn CHƯA ĐẾN ngay trên Sơ đồ POS (đề xuất của Yên Garden 01/2027). Hai hàm mới:
--   swap_reservation_tables  hai khách đổi trọn bộ bàn cho nhau
--   move_reservation_tables  một khách sang bộ bàn khác
--
-- Vì sao cần RPC đổi chéo: reschedule_reservation đổi từng khách một, mà bàn của khách kia đang được giữ nên lượt đầu
-- luôn bị chặn "đã được giữ". Ở đây nhả cả hai rồi gán chéo trong MỘT giao dịch: đổi được cả hai, hoặc không đổi gì.
--
-- Giờ hẹn, số khách, món đặt trước giữ nguyên (gắn với đặt bàn, không gắn với bàn). Mọi luật giữ bàn đi qua
-- assign_reservation_tables (mig 078a + 109): khung giữ của khách thứ ba, bàn ngừng dùng bị từ chối; bàn đang có khách
-- ngồi chỉ bị từ chối khi đã vào khung giữ (60 phút trước giờ hẹn).
--
-- Vì sao chuyển bàn không dùng reschedule_reservation: hàm đó ghi đè giờ + số khách theo màn hình người bấm và xoá yêu
-- cầu điều chỉnh, nên màn hình cũ vài chục giây là mất giờ mới của khách mà không ai biết.
--
-- p_expected_* = bộ bàn người bấm ĐANG NHÌN THẤY. Khác với bàn thật thì từ chối: hai máy cùng đổi một cặp, hoặc bấm lại
-- sau khi rớt mạng, không được phép đổi ngược về chỗ cũ rồi vẫn báo thành công.
--
-- Thứ tự khoá: ĐẶT BÀN (id tăng dần) → advisory bàn + dòng bàn (id tăng dần), như arrive_reservation và
-- reschedule_reservation, nên không deadlock với nhận khách / đổi lịch / khách quét QR.
--
-- Chỉ thêm hàm mới, không đổi bảng hay hàm đang chạy.

CREATE FUNCTION public.swap_reservation_tables(
  p_reservation_a uuid, p_reservation_b uuid, p_expected_a uuid[], p_expected_b uuid[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_a public.reservations%ROWTYPE;
  v_b public.reservations%ROWTYPE;
  v_actor_kind text;
  v_tables_a uuid[];
  v_tables_b uuid[];
  v_table_id uuid;
  v_before_a jsonb;
  v_before_b jsonb;
  v_note constant text := 'Đổi bàn với khách đặt khác tại POS';
BEGIN
  IF p_reservation_a IS NULL OR p_reservation_b IS NULL OR p_reservation_a = p_reservation_b THEN
    RAISE EXCEPTION 'Cần chọn hai khách đặt khác nhau';
  END IF;

  PERFORM 1 FROM public.reservations
  WHERE id IN (p_reservation_a, p_reservation_b)
  ORDER BY id
  FOR UPDATE;
  SELECT * INTO v_a FROM public.reservations WHERE id = p_reservation_a;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy đặt bàn'; END IF;
  -- Kiểm quyền trước khi nói gì về lượt đặt kia.
  v_actor_kind := public.reservation_operator_actor_kind(v_a.store_id);
  SELECT * INTO v_b FROM public.reservations WHERE id = p_reservation_b AND store_id = v_a.store_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy đặt bàn'; END IF;

  IF v_a.requested_arrival_at IS NOT NULL OR v_b.requested_arrival_at IS NOT NULL THEN
    RAISE EXCEPTION 'Khách đang xin điều chỉnh, hãy xử lý yêu cầu đó trước';
  END IF;
  IF v_a.status <> 'confirmed' OR v_b.status <> 'confirmed'
     OR v_a.session_id IS NOT NULL OR v_b.session_id IS NOT NULL THEN
    RAISE EXCEPTION 'Chỉ đổi được khi cả hai khách đã xác nhận và chưa đến';
  END IF;
  IF (v_a.arrival_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <> (v_b.arrival_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date THEN
    RAISE EXCEPTION 'Chỉ đổi được hai khách đặt cùng ngày';
  END IF;

  SELECT array_agg(table_id ORDER BY table_id) INTO v_tables_a
  FROM public.reservation_tables WHERE reservation_id = v_a.id AND released_at IS NULL;
  SELECT array_agg(table_id ORDER BY table_id) INTO v_tables_b
  FROM public.reservation_tables WHERE reservation_id = v_b.id AND released_at IS NULL;
  IF v_tables_a IS NULL OR v_tables_b IS NULL THEN
    RAISE EXCEPTION 'Cả hai khách phải đang được giữ bàn';
  END IF;
  IF v_tables_a IS DISTINCT FROM (SELECT array_agg(t ORDER BY t) FROM unnest(p_expected_a) AS t)
     OR v_tables_b IS DISTINCT FROM (SELECT array_agg(t ORDER BY t) FROM unnest(p_expected_b) AS t) THEN
    RAISE EXCEPTION 'Bàn của khách vừa thay đổi ở máy khác, xem lại rồi chọn lại';
  END IF;
  IF v_tables_a = v_tables_b THEN
    RAISE EXCEPTION 'Hai khách đang giữ cùng một bàn, không có gì để đổi';
  END IF;

  -- Khoá mọi bàn của cả hai theo id tăng dần TRƯỚC: gán từng khách một thì bàn bị khoá theo hai lượt, ngược thứ tự
  -- với một cặp đổi khác đang chạy.
  FOR v_table_id IN
    SELECT DISTINCT t FROM unnest(v_tables_a || v_tables_b) AS t ORDER BY t
  LOOP
    PERFORM public.lock_table_for_session(v_table_id);
    PERFORM 1 FROM public.tables WHERE id = v_table_id FOR UPDATE;
  END LOOP;

  v_before_a := public.reservation_public_json(v_a) || public.reservation_active_table_summary(v_a.id);
  v_before_b := public.reservation_public_json(v_b) || public.reservation_active_table_summary(v_b.id);

  UPDATE public.reservation_tables
  SET released_at = now(), released_by = auth.uid(), release_reason = 'reservation_change'
  WHERE reservation_id IN (v_a.id, v_b.id) AND released_at IS NULL;

  PERFORM public.assign_reservation_tables(v_a.id, v_a.store_id, v_a.arrival_at, v_a.planning_hold_minutes, v_tables_b, auth.uid());
  PERFORM public.assign_reservation_tables(v_b.id, v_b.store_id, v_b.arrival_at, v_b.planning_hold_minutes, v_tables_a, auth.uid());

  UPDATE public.reservations SET updated_at = now() WHERE id = v_a.id RETURNING * INTO v_a;
  UPDATE public.reservations SET updated_at = now() WHERE id = v_b.id RETURNING * INTO v_b;

  -- Nhật ký từng khách chỉ ghi bàn của chính họ, không ghi tên khách kia.
  PERFORM public.append_reservation_event(v_a.id, v_a.store_id, auth.uid(), v_actor_kind, 'rescheduled_by_store',
    v_before_a, public.reservation_public_json(v_a) || public.reservation_active_table_summary(v_a.id), v_note);
  PERFORM public.append_reservation_event(v_b.id, v_b.store_id, auth.uid(), v_actor_kind, 'rescheduled_by_store',
    v_before_b, public.reservation_public_json(v_b) || public.reservation_active_table_summary(v_b.id), v_note);
END;
$$;

CREATE FUNCTION public.move_reservation_tables(p_reservation_id uuid, p_expected uuid[], p_table_ids uuid[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.reservations%ROWTYPE;
  v_actor_kind text;
  v_tables uuid[];
  v_before jsonb;
BEGIN
  SELECT * INTO v_row FROM public.reservations WHERE id = p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy đặt bàn'; END IF;
  v_actor_kind := public.reservation_operator_actor_kind(v_row.store_id);

  IF v_row.requested_arrival_at IS NOT NULL THEN
    RAISE EXCEPTION 'Khách đang xin điều chỉnh, hãy xử lý yêu cầu đó trước';
  END IF;
  IF v_row.status <> 'confirmed' OR v_row.session_id IS NOT NULL THEN
    RAISE EXCEPTION 'Chỉ đổi được khi khách đã xác nhận và chưa đến';
  END IF;
  SELECT array_agg(table_id ORDER BY table_id) INTO v_tables
  FROM public.reservation_tables WHERE reservation_id = v_row.id AND released_at IS NULL;
  IF v_tables IS DISTINCT FROM (SELECT array_agg(t ORDER BY t) FROM unnest(p_expected) AS t) THEN
    RAISE EXCEPTION 'Bàn của khách vừa thay đổi ở máy khác, xem lại rồi chọn lại';
  END IF;

  v_before := public.reservation_public_json(v_row) || public.reservation_active_table_summary(v_row.id);
  PERFORM public.assign_reservation_tables(v_row.id, v_row.store_id, v_row.arrival_at, v_row.planning_hold_minutes, p_table_ids, auth.uid());
  UPDATE public.reservations SET updated_at = now() WHERE id = v_row.id RETURNING * INTO v_row;
  PERFORM public.append_reservation_event(v_row.id, v_row.store_id, auth.uid(), v_actor_kind, 'rescheduled_by_store',
    v_before, public.reservation_public_json(v_row) || public.reservation_active_table_summary(v_row.id), 'Chuyển bàn tại POS');
END;
$$;

REVOKE ALL ON FUNCTION public.swap_reservation_tables(uuid, uuid, uuid[], uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.move_reservation_tables(uuid, uuid[], uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.swap_reservation_tables(uuid, uuid, uuid[], uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.move_reservation_tables(uuid, uuid[], uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';
