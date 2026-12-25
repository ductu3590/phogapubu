# T-009 — POS: Chọn món cho đặt bàn chưa đến

Đặt bàn đã xác nhận (`confirmed`), khách chưa đến: thu ngân chọn món trước, món hiện như bill ở khung đặt bàn. Bàn vẫn là
"Đã đặt". Khi bấm "Khách đã đến", server tự gắn đơn vào phiên nên món nằm trong bill bàn. Không có luồng tiền mới.

- Chỉ quán trả sau (quán trả trước không có nút).
- Lưu không tự in. In bằng "Duyệt & in 2 liên"; sửa sau khi đã in thì nút thành "Duyệt & in phiếu điều chỉnh".
- Lưu / bỏ hết gọi `pos_save_reservation_preorder` / `pos_cancel_reservation_preorder` (mig 153, T-008). Phải áp mig 153
  lên DB trước khi dùng.
- Đơn đã bỏ nhưng còn chờ đối soát hao hụt vẫn nằm trong hàng chờ. Khung đặt bàn, thẻ và hộp chọn món chỉ lấy đơn còn
  sống (`activePreorder`); khối "Món đặt trước cần xử lý" vẫn thấy đơn đã bỏ.

## File chính (`admin-web/`)
- `lib/reservation-preorder-draft.ts` — logic thuần: nạp snapshot, món đã hết, nút chính, loại phiếu in, đơn còn sống.
- `lib/actions/reservation-preorders.ts` — `savePreorder`, `cancelPreorder`.
- `app/admin/pos/manual-order-sheet.tsx` — hộp chọn món, thêm chế độ `preorder`.
- `app/admin/pos/reservation-detail.tsx`, `work-queue.tsx`, `pos-client.tsx`.

## Cách kiểm
- Vitest: `lib/reservation-preorder-draft.test.ts`, `lib/actions/reservation-preorders.test.ts`,
  `app/admin/pos/reservation-food.test.tsx`, `app/admin/pos/manual-order-sheet.test.tsx`.
- Tay: `docs/testing/dat-ban/CHON-MON-DAT-BAN.md`.

## Giới hạn đã biết
- "Tạm hết" trong hộp dựa trên thực đơn POS nạp lúc mở trang; nếu vừa đổi ở máy khác thì server báo lỗi ngay trong hộp.
- Máy khác sửa món trong lúc hộp đang mở: lưu sẽ bị từ chối, đóng hộp rồi mở lại.
