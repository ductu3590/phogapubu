---
id: T-009
title: POS — nút Chọn món cho đặt bàn chưa đến, hiện như bill
agent: frontend-dev
status: in_progress
depends_on: []
paths:
  - admin-web/app/admin/pos/**
  - admin-web/lib/actions/reservation-preorders*
  - admin-web/lib/reservation-preorder-draft*
  - admin-web/lib/reservation-rows*
  - admin-web/types/**
  - docs/testing/dat-ban/**
---
## Mục tiêu
Lời anh Tú: đặt bàn xong đang chờ khách, cạnh nút "Khách đã đến" có thêm nút **Chọn món**. Chọn xong hiện món như bàn đã ngồi và
gọi món, tính vào bill bàn đó luôn; khác DUY NHẤT ở trạng thái bàn: vẫn là "Đã đặt", chưa phải đang ngồi.

## Bối cảnh
- `reservation-detail.tsx`: khung cột phải của đặt bàn (tạo đặt bàn xong POS đã tự mở khung này). Đã có khối "Món đặt trước" + "Duyệt & in 2 liên".
- `manual-order-sheet.tsx`: hộp chọn món đang dùng cho "Thêm món tay" và "Khách lẻ". Dùng lại, KHÔNG viết hộp chọn món thứ hai.
- `work-queue.tsx`: thẻ đặt bàn có nút "Khách đã đến" + "Chi tiết".
- `pos-client.tsx`: `preorders`, `reloadPreorders`, `onPrintPreorder` (đã tự xử lý phiếu gốc / điều chỉnh / in lại).
- Khách đến thì server tự gắn đơn vào phiên; `bill-panel.tsx` đã hiện nhãn "Đặt trước". Không sửa luồng thu tiền.

## Contract (T-008 làm song song — không đổi)
```
pos_save_reservation_preorder(p_reservation_id uuid, p_items jsonb, p_note text, p_expected_revision integer, p_client_request_id uuid)
  p_items: TOÀN BỘ món sau khi sửa [{menu_item_id, quantity, variant_id|null, topping_ids[], note|null}]; p_expected_revision = 0 khi chưa có món
  → {ok, already, order_id, revision, released_revision, total_amount}
pos_cancel_reservation_preorder(p_order_id uuid, p_expected_revision integer, p_client_request_id uuid) → {ok, already, waste_review_required}
```
`current_snapshot.items[]` từ `list_reservation_preorder_queue` có: menu_item_id, name, price (chưa gồm topping), quantity, note, variant_id,
variant_name, toppings [{id,name,price}] — type `PreorderSnapshot` hiện khai thiếu, bổ sung.

## Yêu cầu
- Khung đặt bàn `confirmed`: chưa có món → nút **Chọn món** cạnh / ngay trên "Khách đã đến · mở mâm" ("Khách đã đến" vẫn là nút chính).
  Có món → khối món trình bày như bill: số lượng, tên, lựa chọn / topping, ghi chú, thành tiền (GỒM topping — khối cũ đang nhân thiếu topping),
  dòng **Tạm tính** lấy `totalAmount` của server, và nút **Thêm / sửa món**. Nhãn bàn giữ "Đã đặt".
- Thẻ đặt bàn `confirmed` ở Việc cần xử lý: thêm nút **Chọn món** (đã có món: **Sửa món**), không làm vỡ hàng nút ở cột 400px và điện thoại.
- Đặt bàn chưa xác nhận: không có nút. `arrived` trở đi: thêm món qua bill như cũ.
- Hộp chọn món ở chế độ đặt bàn: tiêu đề `Chọn món · <tên khách> · <bàn>`; mô tả "Món tính vào bill khi khách đến. Chưa in bếp cho tới khi bấm Duyệt & in."
  (hộp cũ ghi "không gửi thông báo bếp" — giữ nguyên cho hai chỗ cũ); nút "Lưu món đặt trước"; nạp sẵn món đang có, giữ ghi chú từng món;
  có ô ghi chú chung. Món không còn trong menu / đang tạm hết: đánh dấu "Tạm hết", chặn lưu tới khi bỏ dòng đó, nói rõ tên món.
  Bỏ hết món đang có → nút thành "Bỏ hết món", có hỏi lại, gọi RPC cancel.
- Lưu lỗi: giữ hộp + món nháp, hiện câu lỗi của server NGAY TRONG hộp. Lỗi mạng gửi lại dùng cùng `client_request_id`; sửa giỏ thì đổi mã.
- KHÔNG tự in khi lưu (khách có thể đặt cho ngày mai): in bằng nút "Duyệt & in 2 liên" sẵn có. Sửa sau khi đã in → nút in phiếu điều chỉnh.
- Lưu xong `reloadPreorders()`; khung giữ nguyên đang mở. Câu "Khách vừa sửa sau lần duyệt" ở `reservation-preorder-panel.tsx` → "Món vừa sửa sau lần duyệt".
- Server action trả `{ok, error}`, không ném; quyền qua `ownerClient()` sẵn có; không tự tính tổng ở server action.
- Logic thuần (snapshot → dòng nháp, dòng nháp → p_items, món nào đã hết) tách ra `admin-web/lib/reservation-preorder-draft.ts`.

## Tiêu chí chấp nhận
- [ ] Vitest cho hàm thuần (topping, lựa chọn, ghi chú giữ nguyên qua vòng nạp → lưu; món đã hết) và cho hai server action
- [ ] Vitest component: nút hiện đúng trạng thái đặt bàn; tạm tính; lỗi hiện trong hộp; "Bỏ hết món" có hỏi lại
- [ ] "Thêm món tay" và "Khách lẻ" giữ nguyên hành vi, có test đặc tả viết trước khi sửa hộp
- [ ] Checklist `docs/testing/dat-ban/CHON-MON-DAT-BAN.md` cho anh Tú (từng bước bấm + kết quả mong đợi); dòng trong `TESTING.md` do orchestrator thêm
- [ ] KHÔNG chạy dev server trỏ prod để tạo dữ liệu; orchestrator tự thử giao diện sau khi ghép với T-008
- [ ] Đạt "Thế nào là xong" ở `docs/WORKFLOW.md`, nợ cũ không tăng
