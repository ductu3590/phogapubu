---
id: T-008
title: RPC cho POS chọn / sửa / bỏ món của đặt bàn chưa đến (mig 153)
agent: backend-dev
status: in_progress
depends_on: []
paths:
  - supabase/migrations/153_*.sql
  - supabase/tests/153_*.test.mjs
---
## Mục tiêu
Thu ngân chọn món cho một đặt bàn ĐÃ XÁC NHẬN, khách chưa đến. Món là đơn `reservation_preorder` sẵn có, nên khi bấm
"Khách đã đến" trigger `reservation_preorder_lifecycle_after` tự gắn đơn vào phiên → nằm trong bill bàn. KHÔNG tạo luồng tiền mới.

## Bối cảnh
Hiện chỉ khách (Mini App, cần token) gọi được `submit_reservation_preorder`; mig 071 khoá khách sửa. Khoá đó GIỮ NGUYÊN.
Định nghĩa đang chạy: mig 066, 067, 069, 071, 072, 086, 093. `write_preorder_revision` (066) ghi món + revision + mutation,
nhưng ghi cứng `actor_kind = 'customer'`. Ràng buộc có sẵn: `orders_one_active_reservation_preorder` (một đơn đặt trước còn
sống / đặt bàn), mutations.action ∈ submit|revise|cancel, revisions.actor_kind ∈ customer|owner|system.
Số 147–152 đã dùng trên prod (nhánh mất mạng) → dùng đúng số 153.

## Contract (T-009 làm song song theo đúng hình này — không đổi)
```
pos_save_reservation_preorder(p_reservation_id uuid, p_items jsonb, p_note text, p_expected_revision integer, p_client_request_id uuid) RETURNS jsonb
  p_items: [{menu_item_id, quantity, variant_id|null, topping_ids: uuid[], note|null}] — TOÀN BỘ món sau khi sửa, không phải phần thêm
  p_expected_revision: 0 khi chưa có món nào; bằng revision đang xem khi sửa
  → {ok:true, already:bool, order_id, revision, released_revision, total_amount}
pos_cancel_reservation_preorder(p_order_id uuid, p_expected_revision integer, p_client_request_id uuid) RETURNS jsonb
  → {ok:true, already:bool, waste_review_required:bool}
```
Luật:
- Quyền: `is_store_pos_operator(store_id của đặt bàn)`; nhân viên phục vụ, anon, quán khác đều bị chặn. `SECURITY DEFINER`,
  `search_path = public`. `REVOKE ALL … FROM PUBLIC, anon, authenticated` rồi `GRANT EXECUTE … TO authenticated`.
- Khoá ĐẶT BÀN trước, ĐƠN sau (như `release_reservation_preorder`) — chạy đua với `arrive_reservation`.
- Chỉ khi đặt bàn `confirmed`. `arrived` → 'Khách đã đến — thêm món trong bill của bàn'. Trạng thái khác → câu tiếng Việt rõ ràng.
  Quá giờ hẹn mà khách chưa đến vẫn cho sửa. KHÔNG áp `preorder_edit_deadline` cho POS.
- Chỉ quán `payment_timing = 'postpay'`. KHÔNG đòi `reservation_preorder_enabled` hay tiền mặt (hai cái đó là cho khách tự đặt).
- Chưa có đơn → tạo như `submit_reservation_preorder` (kèm `created_by = auth.uid()`). Có đơn (kể cả do khách gửi) → sửa, revision +1.
- `p_expected_revision` lệch (kể cả đơn vừa được người khác tạo khi mình truyền 0) → 'Món đặt trước vừa được thay đổi, vui lòng tải lại'.
- Gửi lại cùng `p_client_request_id` + cùng nội dung → trả kết quả cũ, `already = true`, không tạo revision; khác nội dung → lỗi.
- Revision do POS ghi có `actor_kind = 'owner'`.
- Bỏ hết món (cancel): đơn → `cancelled`; đã từng in phiếu → `waste_review_required = true` (như `settle_reservation_preorders`).
  Bỏ xong chọn lại được (đơn mới, expected 0).
- Món / lựa chọn / topping hết hàng: `add_order_line` đã báo lỗi, cả lần lưu quay lui, món cũ giữ nguyên.
- Chỉ TẠO hàm mới, không `CREATE OR REPLACE` hàm đang sống nào (kể cả `write_preorder_revision`).

## Tiêu chí chấp nhận
- [ ] `supabase/migrations/153_pos_reservation_preorder.sql` theo contract
- [ ] `supabase/tests/153_pos_reservation_preorder.test.mjs` (PGlite, nạp migration thật như 067/069) phủ: tạo; sửa; revision lệch;
      gửi lại; khách gửi rồi POS sửa; khách vẫn không sửa được; đặt bàn arrived/pending/huỷ bị chặn; quán trả trước bị chặn;
      vai trò (thu ngân được; nhân viên, quán khác, anon không); món hết → món cũ còn nguyên; bỏ hết món trước / sau khi in; chọn lại sau khi bỏ
- [ ] Test luồng đầy đủ: POS chọn món → duyệt (`release_reservation_preorder`) → sửa → đặt bàn chuyển `arrived` → đơn có đúng `session_id`,
      `table_id`, tổng tiền khớp
- [ ] KHÔNG áp lên prod (orchestrator áp sau review)
- [ ] Đạt "Thế nào là xong" ở `docs/WORKFLOW.md`, nợ cũ không tăng
