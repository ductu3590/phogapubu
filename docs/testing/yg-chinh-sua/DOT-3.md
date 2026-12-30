# Yên Garden chỉnh sửa sau cài đặt — Đợt 3: nhân viên xin huỷ món, phiếu huỷ

Test trên **Bảo Lương** bằng bản web của nhánh: http://localhost:3100. Xong thì **bỏ bàn** test, không cần thu tiền.

Trên điện thoại thật thì mở link này thay cho localhost:3100 (hỏi đăng nhập Vercel trước, rồi đăng nhập MEVO):
https://mevo-git-feat-yg-dot-3-do-duc-tus-projects.vercel.app

**Chuẩn bị hai màn cạnh nhau:**
- **Điện thoại nhân viên:** http://localhost:3100/staff/tables, tài khoản **nhân viên phục vụ** Bảo Lương. Mở trên máy tính thì dùng một
  cửa sổ ẩn danh, thu hẹp lại.
- **POS:** http://localhost:3100/admin/pos, tài khoản **thu ngân** hoặc **chủ quán** Bảo Lương.

Mở một bàn **Khách lẻ** ở POS, gọi một món số lượng 3 và một món số lượng 1.

**Phiếu giấy:** phần mềm MEVO In lấy mẫu phiếu từ mevo.vn, nên trước khi đưa lên mevo.vn thì phiếu huỷ **chưa ra giấy**. POS có thể báo
"in lỗi", bấm **Bỏ qua**. Giấy xem ở Test 6 🅱, làm sau khi đã lên mevo.vn.

## Test 1 — Xin huỷ một phần, thu ngân duyệt
1. Điện thoại: ở món số lượng 3, bấm **Xin huỷ**, bớt còn 2, chọn **Khách đổi ý**, bấm **Gửi xin huỷ**.
2. Nhìn POS, không bấm gì.
3. POS: bấm **Duyệt**.

Đạt khi:
- [ ] Sau bước 1: điện thoại ghi "Đang xin huỷ ×2". Tiền của bàn **chưa đổi**.
- [ ] Sau bước 2: POS tự hiện thẻ **Xin huỷ món** và kêu chuông. Thẻ có tên bàn, tên nhân viên, "×2 / 3", lý do.
- [ ] Sau bước 3: chậm nhất khoảng 6 giây, điện thoại tự đổi thành "Đã huỷ ×2", món còn ×1. Tiền giảm đúng hai phần.

## Test 2 — Không duyệt
1. Điện thoại: xin huỷ món số lượng 1.
2. POS: bấm **Không duyệt**.
3. Điện thoại: bấm **Xin lại**, gửi lần nữa.

Đạt khi:
- [ ] Điện thoại ghi "Không được duyệt". Món và tiền giữ nguyên.
- [ ] Xin lại được, POS lại có thẻ.

## Test 3 — Huỷ cả món
1. POS: ở thẻ vừa rồi, bấm **Duyệt & in phiếu huỷ**.
2. Mở bill bàn đó ở POS.

Đạt khi:
- [ ] Điện thoại: món bị gạch ngang, ghi "Đã huỷ", không còn nút.
- [ ] Bill: món gạch ngang, có lý do, không tính tiền.

## Test 4 — Thu ngân tự huỷ ở bill
1. Bấm ⋮ ở một món → **Số lượng**. Tăng lên, rồi giảm xuống thấp hơn số đang có. Chọn lý do.
2. Bấm **Lưu & in phiếu huỷ**.
3. Bấm ⋮ → **Bỏ món**, chọn lý do, bấm **Bỏ & in phiếu huỷ**.

Đạt khi:
- [ ] Lúc tăng: **không có** nút "Lưu & in phiếu huỷ". Lúc giảm: có.
- [ ] Số lượng và tiền trên bill đúng sau mỗi lần lưu.

## Test 5 — Lúc nào không xin huỷ được, và lúc thu tiền
1. Cho nhân viên gọi thêm một lượt cho bàn đó, **chưa duyệt** ở POS. Xem màn Bàn trên điện thoại.
2. Duyệt lượt đó. Điện thoại xin huỷ một món trong lượt.
3. POS: chưa duyệt yêu cầu, mở bill, bấm **Thanh toán** để xem, rồi quay lại (không thu).

Đạt khi:
- [ ] Bước 1: món của lượt chưa duyệt **không có** nút "Xin huỷ".
- [ ] Bước 2: duyệt xong thì nút hiện ra và xin được.
- [ ] Bước 3: màn Thanh toán nhắc "Còn 1 món đang xin huỷ", nhưng vẫn cho thu.

## Test 6 🅱 — Phiếu huỷ ra giấy (làm sau khi đã lên mevo.vn)
**Kết quả 2026-12-30:** anh Tú báo PASS.

Tải lại trang POS một lần trước khi làm. Bật MEVO In.
1. Nhân viên xin huỷ một món, POS bấm **Duyệt & in phiếu huỷ**.
2. Ở món khác, thu ngân tự giảm số lượng rồi bấm **Lưu & in phiếu huỷ**.

Đạt khi:
- [x] Mỗi lần ra đúng **một** phiếu, chữ to, đầu phiếu ghi **HUỶ MÓN**.
- [x] Phiếu có tên bàn, giờ, món và số lượng **bị huỷ** (không phải số còn lại), lý do, người duyệt. Phiếu ở bước 1 có thêm người xin.
- [x] Phiếu **không có tiền**. Cầm xuống bếp đọc hiểu ngay.

## Cần biết
- **Lượt chưa duyệt không huỷ lẻ được từng món.** Thu ngân bấm **Từ chối** cả lượt, rồi gọi lại món đúng.
- **Thu ngân tự giảm số lượng từ đủ số đang xin trở lên thì yêu cầu tự đóng**, coi như đã duyệt. Giảm ít hơn thì yêu cầu vẫn chờ.
- **Bàn hết hạn chưa thu không có thẻ xin huỷ.** Mở bill của bàn đó, dùng **Bỏ món**.
- **Mất mạng ngay sau khi bấm Duyệt & in:** món có thể đã huỷ mà phiếu không ra, và không có nút in lại phiếu huỷ. Xem lại bill, thấy
  món đã huỷ thì **báo bếp bằng miệng**.
- **Sau khi lên mevo.vn, mọi máy đang mở POS phải tải lại trang một lần.** Máy chưa tải lại sẽ không thấy thẻ xin huỷ.
- Duyệt nhầm thì mở bill: huỷ cả món thì bấm ⋮ → **Khôi phục**, huỷ một phần thì sửa lại **Số lượng**.
