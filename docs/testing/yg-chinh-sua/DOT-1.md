# Yên Garden chỉnh sửa sau cài đặt — Đợt 1: hoá đơn và thêm món

**Trước khi test:** migration 156, 157, 158 đã áp lên DB (2026-12-28). Test trên **Bảo Lương** bằng bản web của nhánh
(`http://localhost:3000`), xong thì đóng bàn test. Muốn phiếu ghi tên thật thay vì "Nhân viên phục vụ", đặt tên hiển thị ở
Cài đặt → Nhân viên.

**Hai lượt test.** Phần mềm MEVO In lấy mẫu phiếu từ mevo.vn, nên trước khi đưa lên mevo.vn thì chữ trên **giấy** vẫn là mẫu cũ.
- **Lượt A, bây giờ:** xem trên màn hình. Mục có dấu 🅱 thì bỏ qua.
- **Lượt B, sau khi lên mevo.vn:** test các mục 🅱, bằng giấy thật và rút mạng thật. (Rút mạng ở bản `localhost` không giống thật vì web
  chạy ngay trên máy.)

**Kết quả 2026-12-28:** anh Tú báo PASS Test 1, 3, 5, 6, 7 (lượt A). Test 2 và Test 8: PASS sau khi sửa. Test 4 chờ giấy (lượt B).
Theo góp ý cùng ngày làm thêm **Test 9, 10, 11**: PASS. **Lượt A xong.**
**Lượt B (giấy, trên mevo.vn): anh Tú báo PASS 2026-12-28. Đợt 1 KHÉP LẠI.**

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

## Test 2 (PASS) — Mạng yếu không ghi món hai lần (quan trọng nhất)
Ở `localhost`: bấm F12 → tab **Network** → chỗ "No throttling" chọn **Offline** thay cho rút dây. 🅱 Làm lại bằng rút mạng thật trên mevo.vn.
1. Mở hộp thêm món, chọn 2 món. **Tắt mạng**, bấm **Thêm & in phiếu bếp**.
   - [ ] KHÔNG hiện bảng lỗi "Console TypeError: Failed to fetch" đè lên màn hình.
   - [ ] Trong hộp hiện "Thêm món không thành công, kiểm tra lại mạng!" (câu mới, xem Test 10).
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

## Test 4 🅱 (đã sửa) — Bill khách không in món đã bỏ, không in lý do
Máy Bảo Lương in qua MEVO In nên giấy vẫn ra **mẫu cũ** tới khi lên mevo.vn. Trước
đó anh duyệt mẫu mới qua ảnh agent gửi; bill giấy test ở lượt B (🅱).
1. Trên một bill có: một món bỏ, một món tặng, một món sửa số lượng. Bấm **In tạm tính**.
   - [ ] Món đã bỏ **không có** trên bill. Món tặng ghi `1 × TẶNG`, 0đ. Món sửa số lượng ghi `<món>: 6 → 4`. **Không có lý do nào.**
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
   - [ ] Lượt chờ duyệt ở POS ghi "NV: <tên>" (cả ở Việc cần xử lý và tab Lượt gọi).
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

## Test 8 — Bàn đã đặt hiện trên Sơ đồ
1. Bấm **Đặt bàn mới**, chọn một bàn trống, giờ đến **còn hơn 1 tiếng** trong hôm nay, gõ tên khách, tạo.
   - [ ] Ô bàn đổi sang màu cam ngay, có biểu tượng đồng hồ + "Đặt HH:mm" và **tên khách**.
   - [ ] Nút lọc **Sắp có khách đặt** đếm cả bàn này.
2. Bấm vào ô đó.
   - [ ] Mở hộp gọi món, có dòng nhắc "Bàn này có khách đặt lúc HH:mm" (còn hơn 1 tiếng nên vẫn xếp khách khác được).
3. Đặt một bàn khác, giờ đến **trong 1 tiếng tới**. Bấm vào ô.
   - [ ] Cũng màu cam như trên, nhưng bấm vào mở chi tiết đặt bàn, có nút **Khách đã đến · mở mâm**.
4. Đặt một bàn cho **ngày mai**.
   - [ ] Ô hôm nay vẫn trắng "Trống". Xem ở Timeline / Đặt bàn.
5. Huỷ các đặt bàn thử.
   - [ ] Ô về "Trống".

## Test 9 (PASS) — Khách đặt đã đến thì bàn chuyển sang đang phục vụ
1. Đặt một bàn trống, giờ đến **trong 1 tiếng tới**, tên và số khách, vd "Anh Long", 6 khách.
   - [ ] Ô màu cam ghi cả tên và số khách: "Anh Long · 6 khách".
2. Bấm ô đó → **Khách đã đến · mở mâm**. Chưa gọi món.
   - [ ] **Sơ đồ:** ô chuyển màu xanh lá "Đang phục vụ", vẫn có "Anh Long · 6 khách", tiền 0đ.
   - [ ] **Timeline:** cột bàn ghi "Anh Long · 6 khách" và "Phục vụ"; thanh xanh ghi "Anh Long (6K)".
   - [ ] **Danh sách** và đầu hoá đơn cũng có tên, số khách.
3. Gọi vài món.
   - [ ] Tiền hiện trong ô, tên và số khách còn nguyên.
4. Mở một bàn khách lẻ (không đặt trước).
   - [ ] Ô như cũ, không có tên khách.

## Test 10 (PASS) — Câu báo khi mất mạng lúc thêm món
1. F12 → Network → **Offline**, thêm món rồi bấm một trong hai nút.
   - [ ] Hiện "Thêm món không thành công, kiểm tra lại mạng!"
2. Bật mạng lại, bấm lại nút **ngay trong hộp đó** (đừng đóng hộp gọi lại từ đầu).
   - [ ] Món vào bill đúng một lần.

## Test 11 (PASS) — Tab "Lượt gọi" có lịch sử duyệt
1. Mở bill một bàn.
   - [ ] Tab giữa tên là **Lượt gọi**. Số đỏ trên tab chỉ đếm lượt chờ duyệt.
2. Cho nhân viên hoặc khách gọi một lượt, duyệt nó.
   - [ ] Lượt xuống mục **Lịch sử duyệt**: món, tiền, ai gọi, "Đã duyệt lúc HH:mm · <người duyệt>".
3. Gọi thêm một lượt nữa.
   - [ ] Lượt mới nằm **trên cùng**, có nút Duyệt / Từ chối; lịch sử ở dưới.
4. Từ chối lượt đó, chọn lý do.
   - [ ] Vào Lịch sử duyệt: tiền gạch ngang, "Đã từ chối lúc HH:mm · <người> · <lý do>". Hoá đơn không tính tiền lượt này.

## Biết trước
- Món thu ngân tự thêm và món đặt trước không qua bước duyệt nên không nằm ở tab Lượt gọi; xem ở tab Lịch sử.
- Nhập bàn có khách đặt vào một mâm khác thì tên khách không đi theo sang mâm đích (Đợt 2 cho gõ tên tay).
- Bàn đang có khách mà tối nay có người đặt: ô vẫn hiện màu đang phục vụ, không hiện giờ đặt.
- Món chỉ gọi một lượt không còn ghi số lượt và giờ ngay trên dòng; xem ở tab Lịch sử.
- Hộp **Từ chối đơn** vẫn hiện lỗi phía sau hộp như trước (làm riêng, phiên khác đang sửa phần này).
- Chế độ phần mềm in: phiếu in bằng nút "In bằng trình duyệt" sau khi thử lại chưa có chữ IN LẠI.
