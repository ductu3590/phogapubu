# Lớp đọc mới, Đợt 1 — bài test (chỉ trong Docker)

**Trạng thái: chờ anh Tú test.** Mã nằm ở nhánh `feat/lop-doc-moi` trên máy, chưa đẩy lên GitHub, chưa đụng máy chủ thật.
Bản thử chạy hoàn toàn trên máy tính này với **quán giả "Quán thử"**: gọi món, thu tiền thoải mái, không ảnh hưởng Yên Garden hay Bảo Lương.

Mở hai cửa sổ trên máy tính này (điện thoại không vào được bản thử):
- **Cửa sổ POS** (Chrome thường): http://localhost:3055/admin/pos, đăng nhập `nguoi1@thu.test`
- **Cửa sổ nhân viên** (Chrome ẩn danh, Ctrl+Shift+N): http://localhost:3055/staff/order, đăng nhập `nguoi3@thu.test`
- Mật khẩu cả hai ghi ở dòng `MK=` trong `scripts/thu-tai/web.sh`

Trang không mở được thì mở Docker Desktop rồi chạy lệnh này trong PowerShell (khoảng 2 phút, dữ liệu mẫu làm mới từ đầu, để nguyên cửa sổ đó):
```powershell
& "C:\Program Files\Git\bin\bash.exe" D:/Code/mevo/.claude/worktrees/lop-doc-moi/scripts/thu-tai/mo-thu.sh
```

## Test 1 — Gọi món qua lại
1. Cửa sổ nhân viên: chọn bàn B01, gọi một món, gửi.
2. Nhìn cửa sổ POS, không chạm vào.
3. POS xác nhận lượt món đó. Nhìn tab **Bàn** và **Đang xử lý** ở cửa sổ nhân viên.

Đạt: hai bên thấy nhau trong khoảng 1 giây, chuông POS kêu một lần, số tiền hai bên bằng nhau.

## Test 2 — Thu tiền, chuyển bàn, xin huỷ món
1. Nhân viên vào **Bàn**, bấm **Xin huỷ** một món. POS thấy yêu cầu và duyệt.
2. POS chuyển một bàn sang bàn trống khác.
3. POS thanh toán một bàn.

Đạt: cửa sổ nhân viên tự đổi theo từng việc, bàn đã thu biến mất, không phải tải lại trang.

## Test 3 — Các trang quản lý
1. Từ POS mở lần lượt Đặt bàn, Hoá đơn, Thu chi, Cấu hình, rồi quay lại POS, khoảng 10 lần.
2. Ở POS tạo một đặt bàn mới. Ở màn Đặt món của nhân viên, xem bàn đó có chữ đã đặt.
3. Tắt "còn bán" một món. Màn Đặt món của nhân viên tự ẩn hoặc báo hết món đó.

Đạt: không trang nào treo, không báo "mất kết nối", số liệu đúng.

## Test 4 — Mất tín hiệu
1. Mở một cửa sổ lệnh, chạy `docker stop mevo-tai-e-rt`. POS báo mất kết nối.
2. Nhân viên gọi một món.
3. Chạy `docker start mevo-tai-e-rt`.

Đạt: lúc mất tín hiệu, món mới vẫn hiện ở POS trong khoảng 5 giây; bật lại thì POS tự nối trong khoảng 15 giây.

## Khác so với bản đang chạy
- Máy in tắt: băng đỏ trên POS hiện chậm nhất khoảng 45 giây (nay khoảng 35 giây).
- Danh sách đặt bàn đổi theo giờ (sắp đến, trễ) làm mới mỗi 60 giây.

## Agent đã kiểm (29/12/2026, không đụng máy chủ thật)
- 2.394 test admin-web, 759 test cơ sở dữ liệu, 76 test đua, 274 test Mini App, 103 test phần mềm in: xanh. Riêng bài đua 7e chập chờn vì lỗi có sẵn của
  `decide_item_void`, xem `docs/decisions.md`.
- Trình duyệt với máy thử: gọi món, thu tiền, chuyển bàn, đặt bàn hiện sau 0,1–0,3 giây; tắt tín hiệu 20 giây và đóng băng cơ sở dữ liệu 45 giây đều tự hồi.
- Người soát độc lập đọc mã: 4 điểm cần sửa, đã sửa 3; điểm thứ tư là cách áp ở dưới.

## Khi lên production (từng bước phải hỏi anh)
1. Sao lưu toàn bộ cơ sở dữ liệu về máy anh, mở thử bản sao.
2. Áp migration 170 rồi 171 **lúc quán đóng cửa**: 170 khoá ghi 21 bảng trong chốc lát, đơn hoặc lượt thu tiền trúng lúc đó có thể bị huỷ. Bản web cũ vẫn chạy bình thường.
3. Kiểm 171 đã áp xong (hàm `read_open_sessions` có thật), rồi mới đưa web mới lên. Test trên Bảo Lương trước.

