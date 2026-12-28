# Yên Garden chỉnh sửa sau cài đặt — Đợt 1: hoá đơn và thêm món

**Trước khi test:** migration 156, 157 đã áp lên DB (2026-12-28). Test trên **Bảo Lương** bằng bản web của nhánh
(`http://localhost:3000`), xong thì đóng bàn test. Muốn phiếu ghi tên thật thay vì "Nhân viên phục vụ", đặt tên hiển thị ở
Cài đặt → Nhân viên.

**Hai lượt test.** Phần mềm MEVO In lấy mẫu phiếu từ mevo.vn, nên trước khi đưa lên mevo.vn thì chữ trên **giấy** vẫn là mẫu cũ.
- **Lượt A, bây giờ:** xem trên màn hình. Mục có dấu 🅱 thì bỏ qua.
- **Lượt B, sau khi lên mevo.vn:** test các mục 🅱, bằng giấy thật và rút mạng thật. (Rút mạng ở bản `localhost` không giống thật vì web
  chạy ngay trên máy.)

## Test 1 — Hai nút ở hộp thêm món
1. Mở bill một bàn, bấm **Gọi thêm món**.
   - [ ] Cuối hộp có hai nút: **Thêm, không in** và **Thêm & in phiếu bếp**. Chưa chọn món thì cả hai khoá.
2. Bấm cùng một món thường 3 lần.
   - [ ] "Món bổ sung" chỉ có một dòng, số lượng 3.
3. Bấm một món có topping, chọn topping, Thêm; làm lại với topping khác.
   - [ ] Ra hai dòng riêng, dưới tên món ghi topping.
4. Gõ tìm không dấu, vd `ga`.
   - [ ] Ra các món có chữ "gà".
5. Bấm **Thêm, không in**.
   - [ ] Hộp đóng, báo "Đã thêm món". Không có phiếu nào ra máy in.
   - [ ] Lúc thông báo còn hiện, nút **Thanh toán** và **In tạm tính** vẫn bấm được.
6. Thêm món khác, bấm **Thêm & in phiếu bếp**.
   - [ ] Ra đúng **một** phiếu bếp, không có phiếu bàn. Phiếu chỉ có món vừa thêm.
   - [ ] 🅱 Phiếu ghi "Thu ngân: <tên>".
7. Vào tab **Lịch sử**, bấm in lại lượt vừa rồi.
   - [ ] Ra một phiếu bếp có chữ **PHIẾU BẾP · IN LẠI**.
8. Làm lại bước 6 với **Khách lẻ** trên một bàn trống.
   - [ ] Bàn mở, bill hiện món, ra một phiếu bếp.

## Test 2 🅱 — Mạng yếu không ghi món hai lần (quan trọng nhất)
1. Mở hộp thêm món, chọn 2 món. **Rút mạng**, bấm **Thêm & in phiếu bếp**.
   - [ ] Trong hộp hiện "Chưa rõ món đã lưu hay chưa. Bấm lại để kiểm tra, không tạo trùng."
   - [ ] Không thêm, bớt được món trong giỏ.
2. Cắm lại mạng, bấm nút **kia** (Thêm, không in).
   - [ ] Hộp đóng. Bill chỉ có 2 món đó **một lần**.
3. Rút mạng, bấm thêm, rồi đóng hộp bằng dấu X. Cắm lại mạng.
   - [ ] POS báo "Chưa rõ món vừa gửi đã lưu hay chưa. Xem lại bill trước khi thêm tiếp."

## Test 3 — Hộp lý do bỏ / tặng món
1. Ở tab Hoá đơn, bấm ⋮ cạnh một món → **Bỏ món**.
   - [ ] Hộp giữa màn hình, ghi "Bỏ món: <tên> ×<số>", có sẵn 5 lý do và "Lý do khác…". Nút **Bỏ món** khoá tới khi chọn lý do.
2. Chọn **Hết đồ**, bấm **Bỏ món**.
   - [ ] Món gạch ngang, 0đ, có lý do và dòng nhỏ ghi lượt nào ("Lượt #.." hoặc "Ghi tay", kèm giờ và tên người gọi). Tổng bill giảm đúng.
3. Tặng một món khác với **Lý do khác…**, gõ lý do.
   - [ ] Để trống thì nút khoá. Gõ rồi lưu được, món ghi "Đã tặng".
4. Bấm ⋮ → **Khôi phục** món đã bỏ.
   - [ ] Món tính tiền lại.
5. 🅱 Mở hộp Bỏ món, rút mạng, bấm Bỏ món.
   - [ ] Câu lỗi hiện **ngay trong hộp**, lý do vẫn giữ. Làm tương tự với **Số lượng** và **Giảm giá**.

## Test 4 🅱 — Bill khách không in lý do
1. Trên một bill có: một món bỏ, một món tặng, một món sửa số lượng. Bấm **In tạm tính**.
   - [ ] Dòng ghi `1 × BỎ`, `1 × TẶNG`, và `<món>: 6 → 4`. **Không có lý do nào.**
   - [ ] Tổng tiền khớp màn hình.
2. Thu tiền, rồi vào Hoá đơn & Báo cáo in lại bill đó.
   - [ ] Cũng không có lý do. Lý do vẫn xem được trong báo cáo.

## Test 5 — Gộp món trùng và ô tìm
1. Gọi Bia hơi x2, rồi lượt sau gọi thêm Bia hơi x3.
   - [ ] Tab Hoá đơn có một dòng Bia hơi x5, tiền bằng cả hai lượt.
2. Bấm vào dòng đó.
   - [ ] Mở ra từng lượt: "Lượt #.. · giờ · tên" (nhân viên, khách) hoặc "Ghi tay · giờ · tên" (thu ngân thêm), mỗi lượt có ⋮ riêng.
3. Bỏ lượt x3.
   - [ ] Còn dòng x2 tính tiền; lượt x3 thành dòng gạch riêng. Lượt x2 không bị đụng.
4. Gõ vào **Tìm món đã gọi…**, không dấu.
   - [ ] Chỉ còn món khớp, ghi "Đang hiện n/m món", tổng tiền **không đổi**. Mở bàn khác thì ô tìm trống.
5. Bấm **Thanh toán**.
   - [ ] Danh sách món cũng gộp như vậy, số tiền cần thu đúng.
6. Gộp bill hai mâm cùng gọi Bia hơi.
   - [ ] Mỗi mâm một dòng riêng, có tên mâm ở đầu nhóm.

## Test 6 — Tên người gọi
1. Nhân viên có tên gọi món từ điện thoại.
   - [ ] Lượt chờ duyệt ở POS ghi "NV: <tên>" (cả ở Việc cần xử lý và tab Lượt gọi mới).
2. Duyệt & in.
   - [ ] Tab Lịch sử ghi "<tên> · Lượt #..".
   - [ ] 🅱 Phiếu bếp ghi "NV: <tên>".
3. Khách quét QR gọi món.
   - [ ] Vẫn ghi "QR khách tại bàn"; 🅱 phiếu bếp ghi "Khách tự gọi".

## Test 7 — Chỗ không được đổi
1. Đặt bàn chưa đến → **Chọn món**.
   - [ ] Vẫn một nút lưu như cũ. Khách đến rồi, bill vẫn có nút in món đặt trước.
2. Mở POS trên điện thoại, mở bill và hộp thêm món.
   - [ ] Hai nút xếp dọc, số lượng, tiền và ⋮ không bị che.

## Biết trước
- Món chỉ gọi một lượt không còn ghi số lượt và giờ ngay trên dòng; xem ở tab Lịch sử.
- Hộp **Từ chối đơn** vẫn hiện lỗi phía sau hộp như trước (làm riêng, phiên khác đang sửa phần này).
- Chế độ phần mềm in: phiếu in bằng nút "In bằng trình duyệt" sau khi thử lại chưa có chữ IN LẠI.
