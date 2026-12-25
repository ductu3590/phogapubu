# T-008 — RPC cho POS chọn / sửa / bỏ món của đặt bàn chưa đến (mig 153)

## Làm gì
Chủ quán hoặc thu ngân chọn món cho đặt bàn **đã xác nhận**, khách chưa đến. Món là đơn `reservation_preorder` sẵn có:
khi bấm "Khách đã đến", đơn tự gắn vào phiên bàn và nằm trong bill. Không có luồng tiền mới.
Migration **chưa áp lên prod**; giao diện POS thuộc T-009.

## File chính
- `supabase/migrations/153_pos_reservation_preorder.sql` — hai hàm mới, không đụng hàm đang sống.
- `supabase/tests/153_pos_reservation_preorder.test.mjs` — PGlite.

## Cách gọi
| RPC | Trả về |
|---|---|
| `pos_save_reservation_preorder(p_reservation_id, p_items, p_note, p_expected_revision, p_client_request_id)` | `{ok, already, order_id, revision, released_revision, total_amount}` |
| `pos_cancel_reservation_preorder(p_order_id, p_expected_revision, p_client_request_id)` | `{ok, already, waste_review_required}` |

- `p_items` là **toàn bộ** món sau khi sửa (1–100 dòng, mỗi dòng 1–99). Bỏ hết món thì gọi RPC cancel.
- `p_expected_revision`: `0` khi chưa có đơn còn sống (kể cả sau khi đã bỏ hết).
- Mỗi lần bấm lưu dùng một `p_client_request_id`; thử lại do mạng thì dùng lại đúng mã và đúng nội dung.
- Lỗi được ném bằng câu tiếng Việt. Server action cần bắt và trả `{ok:false, error}`.

## Luật
- Quyền: `is_store_pos_operator`. Chỉ quán `postpay`. Không áp hạn sửa của khách, không đòi bật đặt món trước / tiền mặt.
- Khoá đặt bàn trước, đơn sau.
- Sửa sau khi đã duyệt: revision tăng, `released_revision` đứng yên tới khi duyệt lại.
- Bỏ món của đơn đã in phiếu: `waste_review_required = true`.
- Revision POS ghi có `actor_kind = 'owner'`. Khách vẫn không sửa / huỷ được (mig 071).

## Cách kiểm
```
PGLITE_MODULE=<repo>/admin-web/node_modules/@electric-sql/pglite/dist/index.js node --test supabase/tests/153_pos_reservation_preorder.test.mjs
```
Sau khi áp mig 153 (chỉ orchestrator): xác nhận một đặt bàn, lưu món, duyệt, sửa, bấm "Khách đã đến", mở bill bàn xem đủ món và tổng.
