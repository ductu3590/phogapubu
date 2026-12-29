-- 169_store_bill_templates.sql — Mẫu hoá đơn theo quán, spec YG sau cài đặt mục 4.10. Mỗi quán một dòng; không có
-- dòng = in theo mẫu gốc (nằm trong admin-web/lib/bill-template.ts, không lưu ở DB).
--
-- Quyền: đọc = người vận hành đang bật của quán (người in được bill thì đọc được mẫu); ghi = CHỈ chủ quán, và chỉ qua
-- save_bill_template (không ai được INSERT / UPDATE / DELETE thẳng vào bảng).
-- DB chỉ chặn hình dạng thô (object, dưới 8KB); nội dung do parseBillTemplate làm sạch ở cả lúc ghi lẫn lúc in.
-- Chỉ thêm bảng và hàm mới, không vá hàm đang chạy: web cũ chạy tiếp bình thường.

DO $pre$
BEGIN
  IF to_regclass('public.stores') IS NULL THEN
    RAISE EXCEPTION 'mig 169: thiếu bảng stores';
  END IF;
  IF to_regprocedure('public.is_store_scoped_operator(uuid)') IS NULL THEN
    RAISE EXCEPTION 'mig 169: thiếu hàm is_store_scoped_operator(uuid) (mig 029)';
  END IF;
  IF to_regprocedure('public.is_store_owner_of(uuid)') IS NULL THEN
    RAISE EXCEPTION 'mig 169: thiếu hàm is_store_owner_of(uuid) (mig 045)';
  END IF;
END
$pre$;

CREATE TABLE public.store_bill_templates (
  store_id   uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
  layout     jsonb NOT NULL,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT store_bill_templates_layout_object CHECK (jsonb_typeof(layout) = 'object'),
  CONSTRAINT store_bill_templates_layout_size CHECK (pg_column_size(layout) < 8192)
);

ALTER TABLE public.store_bill_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.store_bill_templates FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.store_bill_templates TO authenticated;

CREATE POLICY store_bill_templates_operator_read ON public.store_bill_templates
  FOR SELECT TO authenticated USING (public.is_store_scoped_operator(store_id));

-- p_layout NULL = về mẫu gốc (xoá dòng).
CREATE FUNCTION public.save_bill_template(p_store_id uuid, p_layout jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_store_owner_of(p_store_id) THEN
    RAISE EXCEPTION 'Chỉ chủ quán mới sửa được mẫu hoá đơn';
  END IF;
  IF p_layout IS NULL THEN
    DELETE FROM public.store_bill_templates WHERE store_id = p_store_id;
  ELSE
    INSERT INTO public.store_bill_templates (store_id, layout, updated_by, updated_at)
    VALUES (p_store_id, p_layout, auth.uid(), now())
    ON CONFLICT (store_id) DO UPDATE
      SET layout = EXCLUDED.layout, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at;
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.save_bill_template(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_bill_template(uuid, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
