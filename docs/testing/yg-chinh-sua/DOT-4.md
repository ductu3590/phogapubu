# Yên Garden chỉnh sửa sau cài đặt — Đợt 4: bàn đã bỏ, mẫu hoá đơn

Test trên **Bảo Lương** bằng bản web của nhánh: http://localhost:3100, đăng nhập **chủ quán** Bảo Lương.

Nếu đang có mẫu hoá đơn muốn giữ thì đừng bấm **Về mẫu gốc**. Hiện Bảo Lương và Yên Garden đều đang dùng mẫu gốc.

## Test 1 — Tab "Bàn đã bỏ"
1. POS: mở một bàn **Khách lẻ**, gọi 2 món, rồi **bỏ bàn** đó.
2. Vào **Báo cáo** → tab **Bàn đã bỏ** → **Hôm nay**. Bấm vào dòng của bàn vừa bỏ.
3. Bấm **Xuất Excel**, mở file.

Đạt khi:
- [ ] Bàn vừa bỏ nằm trên cùng, đúng giờ, tên bàn, số món, tiền, người bỏ.
- [ ] Bấm vào thì thấy đủ món theo từng lượt gọi.
- [ ] Tab **Doanh thu** không tăng thêm tiền của bàn này.
- [ ] Excel có đủ bàn và món như trên màn.

## Test 2 — Sửa mẫu hoá đơn
1. Từ POS bấm **Cài đặt** → mục **In ấn và mẫu hoá đơn** → **Sửa mẫu hoá đơn**. Màn chỉnh mẫu hiện ngay trong hộp Cài đặt.
2. Đổi **Tên quán** thành **Rất lớn**. Ẩn **Giờ in**. Kéo (hoặc bấm mũi tên) đưa **Số điện thoại** lên trên **Địa chỉ**. Sửa **Lời cuối**.
3. Chưa lưu, bấm **X** tắt hộp. Chọn **Huỷ** để ở lại.
4. Bấm **Lưu**, rồi bấm **X** tắt hộp.
5. Mở lại **Cài đặt** → **Sửa mẫu hoá đơn**, bấm nút **Cài đặt** phía trên bên trái.

Đạt khi:
- [ ] Mỗi lần sửa, hình hoá đơn bên phải đổi theo ngay.
- [ ] Bước 3 có hỏi trước khi thoát, và chọn ở lại thì thay đổi còn nguyên.
- [ ] Bước 4 về thẳng POS, không hỏi, không còn hộp nào hiện ra.
- [ ] Bước 5 mở lại vẫn đúng mẫu vừa lưu, và nút **Cài đặt** về lại các mục cài đặt trong cùng hộp.
- [ ] Không có nút ẩn ở **Tên quán** và **Bàn, món, tổng tiền**.

## Test 3 — Về mẫu gốc
1. Bấm **Về mẫu gốc**, đồng ý.

Đạt khi:
- [ ] Hình bên phải về đúng hoá đơn quán đang dùng.

## Test 5 — Cài đặt chung: tìm mục
**Kết quả 2026-12-30:** anh Tú báo PASS.

1. Từ POS bấm **Cài đặt**. Lần lượt bấm các mục ở danh mục bên trái.
2. Vào **Âm thanh thông báo**, chọn kiểu chuông khác, bấm **Lưu kiểu chuông**.
3. Mở trên điện thoại (hoặc thu hẹp cửa sổ): bấm vào một mục, rồi bấm **Các mục cài đặt**.

Đạt khi:
- [x] Thấy đủ 8 mục cùng lúc, bấm mục nào chỉ hiện mục đó, không thiếu cài đặt nào so với trước.
- [x] Dòng nhỏ dưới tên mục đúng với cài đặt hiện tại, và đổi theo sau khi lưu ở bước 2.
- [x] Trên điện thoại hiện danh mục trước, vào mục rồi quay lại được.

## Test 6 — Cài đặt chung: sửa dở
**Kết quả 2026-12-30:** anh Tú báo PASS.

1. Vào **Thông tin quán**, sửa **Địa chỉ quán** nhưng chưa lưu. Bấm sang mục khác rồi quay lại.
2. Bấm **X** tắt hộp. Chọn **Huỷ**.
3. Sửa địa chỉ về như cũ, vào **Hiển thị trên Mini App**, sửa **Phạm vi ship**, bấm **Lưu**, rồi bấm **X**.

Đạt khi:
- [x] Bước 1: mục đang sửa có chấm cam, chữ đang gõ còn nguyên khi quay lại.
- [x] Bước 2: có hỏi trước khi thoát và nêu đúng tên mục.
- [x] Bước 3: tắt hộp không hỏi. Mở lại thấy phạm vi ship mới, còn địa chỉ và số điện thoại vẫn như cũ.

## Test 4 🅱 — Ra giấy (làm sau khi đã lên mevo.vn)
**Kết quả 2026-12-30:** anh Tú báo PASS.

Phần mềm MEVO In lấy hoá đơn từ mevo.vn nên mẫu mới chỉ ra giấy sau khi đưa lên. Cầm sẵn một tờ hoá đơn in trước đó để so.
1. Để **mẫu gốc**, in hoá đơn một bàn.
2. Sửa mẫu như Test 2, **Lưu**, bấm **In thử**, rồi in hoá đơn một bàn.
3. **Về mẫu gốc**.

Đạt khi:
- [x] Bước 1: giống tờ cũ.
- [x] Bước 2: giấy giống hình bên phải trên trang, chữ không bị cắt mép, đủ món và tổng tiền.

## Cần biết
- **Thông tin quán và Hiển thị trên Mini App nay lưu riêng**, mỗi mục một nút Lưu.
- **"Tiền không thu" là tiền các món còn lại trên bàn lúc bỏ**, không tính vào doanh thu. Món đã bỏ riêng trước đó thì gạch ngang và không
  cộng tiền.
- **Một lượt bị "Huỷ đơn" riêng trước khi bỏ bàn vẫn tính vào bàn đã bỏ**, và số lượt sau đó có thể hơn POS một số. Lượt bị "Từ chối" thì
  không tính.
- **Khách đã trả tiền mà quán bấm Bỏ bàn thì tiền nằm ở đây, không nằm ở doanh thu.** Thu tiền xong phải bấm **Thanh toán**.
- **Mẫu chỉ áp cho hoá đơn đưa khách.** Phiếu bếp, phiếu huỷ không đổi.
- **Phiếu in thử** luôn ghi "PHIẾU IN THỬ" và không có mã QR. Mã QR trong hình xem trước là mã giả.
- **Nút Back của trình duyệt và Đăng xuất không hỏi** khi mẫu chưa lưu. Muốn thoát thì bấm **X** hoặc nút **Cài đặt**.
- **Tải lại trang (F5) khi đang chỉnh mẫu** thì màn này thành trang riêng; bấm **Cài đặt** là về trang Cài đặt.
- **Lưu mẫu xong là áp ngay** cho mọi máy in của quán, kể cả lúc đang bán.
- Mạng chập đúng lúc in thì hoá đơn ra theo mẫu gốc, vẫn đủ món và tiền.
