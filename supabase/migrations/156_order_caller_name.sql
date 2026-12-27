-- Mig 156: tên người gọi từng lượt món (hoá đơn, POS).
--
-- Tên = display_name (mig 101) đã cắt khoảng trắng; để trống hoặc là email thì ra tên vai trò, để không lộ email
-- nhân viên. Tài khoản đã khoá vẫn ra tên (lượt món cũ vẫn phải nói ai gọi). Không phải tài khoản quán → NULL
-- (đơn khách quét QR có created_by NULL).

CREATE OR REPLACE FUNCTION public.operator_display_name(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT CASE
           WHEN btrim(mo.display_name) <> '' AND position('@' IN mo.display_name) = 0 THEN btrim(mo.display_name)
           ELSE CASE mo.role
                  WHEN 'store_owner' THEN 'Chủ quán'
                  WHEN 'store_manager' THEN 'Quản lý'
                  WHEN 'store_cashier' THEN 'Thu ngân'
                  WHEN 'store_staff' THEN 'Nhân viên phục vụ'
                  WHEN 'mevo_superadmin' THEN 'MEVO'
                END
         END
    FROM public.mevo_operators mo
   WHERE mo.user_id = p_user_id;
$$;

-- Hàm nội bộ: chỉ các RPC SECURITY DEFINER khác gọi.
REVOKE ALL ON FUNCTION public.operator_display_name(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_order_caller_name(p_order_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_store uuid;
  v_created_by uuid;
BEGIN
  SELECT o.store_id, o.created_by INTO v_store, v_created_by FROM public.orders o WHERE o.id = p_order_id;
  -- Đơn không tồn tại cũng báo như không có quyền (superadmin qua được is_store_scoped_operator(NULL)).
  IF v_store IS NULL OR NOT public.is_store_scoped_operator(v_store) THEN
    RAISE EXCEPTION 'Không có quyền';
  END IF;
  RETURN public.operator_display_name(v_created_by);
END;
$$;

REVOKE ALL ON FUNCTION public.get_order_caller_name(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_order_caller_name(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
