# Kênh báo trực tiếp im lặng sau khi tải trang — bài test

**Anh Tú PASS Test 1–3 (2026-12-29).** Bản sửa (`78c6d68`) đã vào main cùng Đợt 3 (`cb51ca9`). Test bằng tài khoản **Bảo Lương**. Cần hai máy: điện thoại (màn nhân viên) và máy POS.
Test này tạo đơn thật ở Bảo Lương, xong nhớ huỷ đơn và đóng bàn.

Mở ở bản xem trước (hỏi đăng nhập Vercel trước, rồi đăng nhập MEVO):
- Điện thoại: https://mevo-git-feat-lop-doc-moi-do-duc-tus-projects.vercel.app/staff/orders
- Máy POS: https://mevo-git-feat-lop-doc-moi-do-duc-tus-projects.vercel.app/admin/pos

## Test 1 — Màn "Đang xử lý" của nhân viên
Màn này không tự hỏi lại định kỳ, nên thấy lỗi rõ nhất.
1. Trên điện thoại mở **Đang xử lý**, **tải lại trang**, chờ dòng "Đang cập nhật trực tiếp". Không chạm vào nữa.
2. Ở máy khác, gửi một đơn mới cho một bàn.

Đạt: đơn hiện trên điện thoại trong khoảng 2 giây, không cần tải lại. Lặp lại 3 lần, lần nào cũng tải lại trang trước.

## Test 2 — Màn "Bàn" của nhân viên
1. Mở **Bàn**, tải lại trang, chờ "Đang cập nhật trực tiếp".
2. Ở POS mở một bàn trống.

Đạt: bàn đổi trạng thái trên điện thoại trong khoảng 2 giây.

## Test 3 — POS vẫn như cũ
1. Tải lại POS, gửi đơn từ điện thoại, bấm gọi nhân viên.
2. Chuyển qua lại giữa Bàn, Sơ đồ, Hoá đơn khoảng 10 lần.

Đạt: đơn và chuông hiện như thường, không treo, không báo "mất kết nối".

## Agent đã kiểm
- 2.237 test admin-web, kiểm kiểu, lint: xanh. `lib/realtime-auth.test.ts` chạy supabase-js thật với ổ cắm mạng giả: mã cũ đỏ vì yêu cầu vào kênh
  không kèm phiên đăng nhập, mã mới xanh.
- Realtime thật trong Docker (thử bằng script, không phải màn hình): gắn phiên trước thì nhận 3/3 tin, mở ngay thì 0/3.
- Trình duyệt thật trên Bảo Lương: phiên làm Đợt 3 báo 80/80 bài đạt; màn Bàn đổi sau 1,8 giây (trước khi sửa thì luôn bị từ chối nghe).
