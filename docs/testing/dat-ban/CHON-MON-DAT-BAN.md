# POS — Chọn món cho đặt bàn chưa đến (T-009)

**Trước khi test:** migration 153, 154, 155 đã áp lên DB, admin-web có bản mới. Đăng nhập POS một quán trả sau (Bảo Lương hoặc
Yên Garden). Tạo một đặt bàn, xác nhận và chọn bàn.

## Test 1 — Chọn món lần đầu
1. Ở Việc cần xử lý (đặt bàn sắp đến giờ), bấm **Chọn món** trên thẻ. Nếu thẻ chưa hiện thì bấm đặt bàn trên Timeline.
   - [ ] Hộp tiêu đề "Chọn món · tên khách · bàn", mô tả "Món tính vào bill khi khách đến. Chưa in bếp…".
2. Chọn 2 món, một món có lựa chọn hoặc topping, gõ Ghi chú chung, bấm **Lưu món đặt trước**.
   - [ ] Hộp đóng; khung đặt bàn hiện món, số lượng, topping, thành tiền, **Tạm tính**.
   - [ ] Bàn vẫn "Đã đặt". Chưa có phiếu nào in ra.
   - [ ] Thẻ ở Việc cần xử lý đổi nút thành **Sửa món**.

## Test 2 — In rồi sửa
1. Bấm **Duyệt & in 2 liên**.
   - [ ] In ra phiếu bếp.
2. Bấm **Thêm / sửa món**, tăng số lượng một món, lưu.
   - [ ] Nút in ghi **Duyệt & in phiếu điều chỉnh**.
3. Bấm nút đó.
   - [ ] In ra **PHIẾU ĐIỀU CHỈNH**, không báo "Phiếu gốc đã có".
4. Không sửa gì, bấm **In lại phiếu**, nhập lý do.
   - [ ] Phiếu ghi **PHIẾU BẾP · IN LẠI** (không ghi điều chỉnh, để bếp không làm hai lần).

## Test 3 — In → bỏ hết món → chọn lại
1. Với đặt bàn đã in ở Test 2, bấm **Thêm / sửa món**, bớt mọi món về 0.
   - [ ] Nút dưới cùng thành **Bỏ hết món**.
2. Bấm, rồi bấm **Huỷ** ở hộp hỏi lại.
   - [ ] Chưa mất gì.
3. Bấm lại **Bỏ hết món** và xác nhận.
   - [ ] Khung không còn món, hiện lại nút **Chọn món**; thẻ cũng ghi **Chọn món**.
   - [ ] Khối "Món đặt trước cần xử lý" có dòng **Đối soát món đã huỷ/in**.
4. Bấm **Chọn món**, chọn món khác, lưu.
   - [ ] Lưu được, khung chỉ hiện món mới (không hiện món đã bỏ).
   - [ ] Sửa thêm lần nữa vẫn lưu được.
   - [ ] Dòng đối soát của đơn cũ vẫn còn cho đến khi bấm đối soát.
   - [ ] **Duyệt & in 2 liên** in ra phiếu bếp mới.

## Test 4 — Món tạm hết
1. Với đặt bàn đã có món, vào Thực đơn bật **Tạm hết** cho một món đã chọn, tải lại POS, mở **Thêm / sửa món**.
   - [ ] Dòng đó ghi "Tạm hết", có nút **Bỏ dòng**; câu cảnh báo nêu đúng tên món; không lưu được.
2. Bấm **Bỏ dòng**, lưu.
   - [ ] Lưu được. Nhớ tắt Tạm hết.

## Test 5 — Khách đến
1. Bấm **Khách đã đến · mở mâm**.
   - [ ] Bill bàn có lượt "Món đặt trước", tổng tiền khớp Tạm tính trước đó.
   - [ ] Khung đặt bàn không còn nút chọn món; thêm món qua bill như cũ.

## Test 6 — Chỗ cũ và điện thoại
1. Mở "Thêm món tay" ở một bill, và "Khách lẻ".
   - [ ] Giống như trước: "Thêm vào bill · không báo bếp", không có ô ghi chú chung.
2. Mở POS trên điện thoại.
   - [ ] Hàng nút trên thẻ đặt bàn không vỡ; hộp chọn món cuộn và lưu được.
3. Mở đặt bàn còn **chờ duyệt**.
   - [ ] Không có nút Chọn món.
