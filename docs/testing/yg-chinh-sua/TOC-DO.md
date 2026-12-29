# Tốc độ mở Cài đặt / Báo cáo / Kho / Hoá đơn — bài test

Đã lên mevo.vn 2026-12-29 (main `8f3028f`), anh Tú PASS Test 1–5. Test bằng tài khoản **Bảo Lương**, trên máy tính có chuột.
Bản này đọc và ghi dữ liệu thật của Bảo Lương như bình thường.

Mở ở một trong hai chỗ (đều là bản dựng thật; localhost:3000 KHÔNG thấy được tải sẵn):
- Trên mạng, tốc độ giống thật: https://mevo-git-feat-yg-toc-do-do-duc-tus-projects.vercel.app/admin/pos (hỏi đăng nhập Vercel trước, rồi đăng nhập MEVO)
- Tại máy: http://localhost:3100/admin/pos

## Test 1 — Rê rồi bấm
1. Mở POS, chờ 3 giây. Để chuột lên nút **Kho** chừng 1 giây rồi bấm.
2. Làm tương tự với **Báo cáo**, **Hoá đơn**, **⚙ Cài đặt**.

Đạt: nội dung hiện gần như ngay, không thấy khung xám nhấp nháy hoặc chỉ thoáng qua.

## Test 2 — Bấm liền, không rê
Bấm nhanh vào **Công nợ**, **Thu chi**, rồi các tab trong **Cài đặt** (Sơ đồ bàn & QR, Nhân viên, Ưu đãi).

Đạt: mở được hết, đúng trang, nhanh hơn mevo.vn hiện nay một chút.

## Test 3 — Số liệu không bị cũ
1. Mở **Hoá đơn**, nhớ số hoá đơn hôm nay, đóng lại.
2. Thu tiền một bàn, để chuột lên **Hoá đơn** rồi mở lại.

Đạt: có hoá đơn vừa thu (chậm nhất vài giây sau khi mở). Tên người xem ở Hoá đơn vẫn đúng.

## Test 4 — Phân quyền
1. Đăng nhập **thu ngân** Bảo Lương: không có nút Cài đặt; gõ thẳng `/admin/settings` thì về POS.
2. Đăng xuất rồi gõ `/admin/pos`: về trang đăng nhập.

## Test 5 — Khách gọi nhân viên (PASS 2026-12-29)
Chỉ test khi quán đóng. Mở http://localhost:3100/staff/order bằng tài khoản nhân viên **Bảo Lương**.
1. Từ Mini App Bảo Lương (hoặc máy khác), bấm **Gọi nhân viên** ở một bàn.
2. Trên màn nhân viên: thanh có tên bàn hiện lên và kêu chuông. Thử ở cả tab Đặt món, Đang xử lý, Bàn.
3. Chạm vào thẻ bàn để tắt.

Đạt: thường hiện trong 1–2 giây, chậm nhất khoảng 5 giây. Chạm vào là thẻ mất.

## Đã kiểm tự động (2026-12-28)
- 2.226 test web đạt, trong đó có bài bắt mọi trang `/admin`, `/staff` phải tự chặn vai.
- Bản dựng thật tại máy: lượt chuyển trang 1.017 → 601ms (7 lần, máy anh xa cơ sở dữ liệu nên chênh nhiều hơn trên mevo.vn).
  Hoá đơn bấm ngay 1.293ms, rê trước 35ms. Cài đặt 690ms, 38ms. Lướt nhanh qua 6 nút: không tải thừa trang nào.
- Thu ngân gọi thẳng 4 trang của chủ quán và người chưa đăng nhập: đều bị chuyển đi, không lộ số tài khoản.
- Bốn bộ thử trình duyệt trên Bảo Lương, chạy sáng 2026-12-29 trên bản dựng thật lúc quán đóng: 70/70 đạt, đã dọn dữ liệu thử.
- Màn nhân viên: mỗi lần hỏi "có khách gọi không" còn 1 lượt vào cơ sở dữ liệu thay vì 3, nhịp dự phòng 5 giây thay vì 2 giây.
  6 bài thử mới, tổng 2.232 đạt. Bộ thử mới
  `e2e/goi-nhan-vien.spec.ts` (2026-12-29) 4/4 đạt: thẻ hiện sau khoảng 1,4 giây ở cả 3 tab, mất tín hiệu trực tiếp thì 3,4 giây.
