# Thao tác bàn có hình, đổi bàn hai khách đặt, bàn mới đúng dãy — bài test Đợt 1 (trong Docker)

**Trạng thái: anh Tú PASS 2027-01-02.** Anh Tú duyệt đưa lên mevo.vn cùng ngày; migration 175 đã áp lên máy chủ thật 18:30.
Bản thử dùng quán giả "Quán mẫu kiểu Yên Garden", xếp bàn giống Yên Garden, bấm thoải mái.

- Mở http://localhost:3055/admin/pos, đăng nhập `nguoi9@thu.test` (chủ quán) hoặc `nguoi10@thu.test` (thu ngân)
- Mật khẩu ghi ở dòng `MK=` trong `scripts/thu-tai/web.sh`
- Bấm tab **Sơ đồ** trước khi bắt đầu

Muốn làm mới dữ liệu (bàn đang ngồi, khách đặt quanh giờ hiện tại), chạy trong PowerShell rồi tải lại trang:
```powershell
& "C:\Program Files\Git\bin\bash.exe" D:/Code/mevo/.claude/worktrees/in-bill-bao-do/scripts/thu-tai/lam-moi-ban.sh
```

## Test 1 — Chuyển bàn
1. Bấm **S31** (Chú Vinh). Kéo cột phải xuống mục **Thao tác S31**.
2. Bấm **Chuyển bàn**. Nhìn sơ đồ: bàn chọn được viền cam nét đứt, bàn không chọn được mờ đi.
3. Bấm **S32**, xem hình ở cột phải, rồi bấm **Chuyển S31 sang S32**.

Đạt: Chú Vinh ngồi S32, đủ món và tiền; S31 thành bàn trống; bill của S32 vẫn mở.

## Test 2 — Huỷ giữa chừng
1. Bấm **Chuyển bàn** ở một bàn, chọn một bàn trống, rồi bấm **Huỷ, quay lại** (làm lại lần nữa với phím Esc).

Đạt: về đúng bill cũ, không bàn nào thay đổi.

## Test 3 — Thêm bàn, rồi đổi riêng một bàn của mâm
1. Ở bill Chú Vinh bấm **Thêm bàn**, chọn một bàn trống, xác nhận.
2. Bấm **Chuyển bàn**: cột phải hỏi **Chuyển bàn nào?** Chọn "Chỉ …", bấm một bàn trống, xác nhận.

Đạt: sau bước 1 khách ngồi hai bàn, một hoá đơn. Sau bước 2 chỉ bàn được chọn đổi, hoá đơn không đổi.

## Test 4 — Nhập bàn
1. Bấm **V1** (Anh Phúc, đang giảm 10%), bấm **Nhập bàn**, rồi bấm **T1** hoặc **T2**.
2. Đọc dòng cảnh báo vàng, rồi xác nhận.

Đạt: trước khi xác nhận có báo giảm giá của V1 sẽ bị bỏ; xong thì V1, T1, T2 chung một hoá đơn và màn mở đúng hoá đơn đó.

## Test 5 — Hai khách đặt đổi bàn cho nhau
1. Bấm **S34** (Chị Hoa). Ở mục **Đổi chỗ** bấm **Đổi với khách khác**.
2. Bấm **S25** (Anh Nam), xem hai dòng đổi, rồi bấm **Đổi bàn cho nhau**.

Đạt: Chị Hoa sang S25, Anh Nam sang S34; giờ hẹn và món đặt trước của Chị Hoa còn nguyên. Trước khi đổi có nhắc phiếu bếp của Chị Hoa đã in, cần in lại.

## Test 6 — Chuyển khách đặt sang bàn trống
1. Mở một khách đặt, mục **Đổi chỗ**, bấm **Chuyển bàn**, chọn bàn trống, xác nhận.

Đạt: khách đặt sang bàn mới, giờ hẹn giữ nguyên.

## Test 7 — Bàn mới đứng đúng dãy
1. Đăng nhập chủ quán, thêm bàn **S37** khu Sân trung tâm, **T9** khu Vườn thông.
2. Về Sơ đồ.

Đạt: bàn mới đứng ngay dưới bàn cuối của dãy đó (S37 dưới S36, T9 dưới T8), không nhảy sang khu khác; các bàn cũ không xê dịch.

## Test 8 — Bấm bàn đã đặt, khách còn lâu mới đến
Làm mới dữ liệu trước (lệnh ở đầu trang) để S21, S22 còn hơn một tiếng mới tới giờ.
1. Bấm **S22** (Anh Ba).
2. Bấm **Chọn món**, chọn một món, bấm nút lưu.
3. Bấm lại **S22**, bấm **Mở S22 cho khách khác**, chọn một món, bấm **Thêm, không in**.
4. Bấm **S32** (bàn trống màu trắng).

Đạt: bước 1 ra khung khách đặt của Anh Ba, không ra bảng gọi món. Bước 2 món nằm ở phần Món đặt trước, bàn vẫn màu cam. Bước 3 bảng gọi món có nhắc giờ Anh Ba đến, thêm xong S22 mới thành Đang phục vụ; Anh Ba vẫn còn đặt S21. Bước 4 ra bảng gọi món ngay như cũ.
Ghi chú: còn dưới một tiếng thì nút Mở bàn cho khách khác không hiện nữa, vì bàn đã giữ cho khách đặt.

## Test 9 — Màn nhỏ
1. Thu hẹp cửa sổ trình duyệt (hoặc dùng máy tính bảng), làm lại Test 1.

Đạt: bảng xem lại nằm dưới đáy, bàn vẫn thấy và bấm được ở phía trên.

## Test 10 — Nhân viên thấy số bàn ở Đang xử lý
1. Đăng nhập `nguoi11@thu.test`, mở tab **Đang xử lý**.
2. Ở máy thu ngân, đổi bàn khách đặt đã chọn món (Chị Hoa) với khách khác.

Đạt: món khách đặt trước hiện đúng số bàn đang giữ kèm giờ khách đến, không còn "Bàn ?"; thu ngân đổi bàn thì số bàn tự đổi theo.
