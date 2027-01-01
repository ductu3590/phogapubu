# Tự in hoá đơn, báo đỏ gọn lại, nhân viên xem món đặt trước — bài test (trong Docker)

**Trạng thái: Claude test bằng Playwright trên bản thử Docker, đạt; anh Tú bận nên duyệt đưa thẳng lên thật (2027-01-01).** Migration 174 áp lên máy chủ thật 2027-01-01 18:30, web lên mevo.vn ngay sau đó. Chưa in thử ra giấy. Quay lui web: trỏ mevo.vn về `dpl_52hmnouAx4mzcmA6jSU6RNwxVHJv` trên Vercel, cơ sở dữ liệu để yên.
Bản thử dùng quán giả "Quán thử", bấm thoải mái, không ảnh hưởng quán nào.

- **Cửa sổ POS** (Chrome thường): http://localhost:3055/admin/pos, đăng nhập `nguoi1@thu.test`
- **Cửa sổ nhân viên** (Chrome ẩn danh, Ctrl+Shift+N): http://localhost:3055/staff/preorders, đăng nhập `nguoi3@thu.test`
- Mật khẩu ghi ở dòng `MK=` trong `scripts/thu-tai/web.sh`

Trang không mở được thì mở Docker Desktop rồi chạy lệnh này trong PowerShell (khoảng 2 phút, dữ liệu làm mới từ đầu, giờ khách đặt tính quanh lúc chạy lệnh):
```powershell
& "C:\Program Files\Git\bin\bash.exe" D:/Code/mevo/.claude/worktrees/in-bill-bao-do/scripts/thu-tai/mo-thu.sh
```

## Test 1 — Thu tiền là in hoá đơn
1. POS: mở một bàn đang ngồi, bấm **Thanh toán**. Nhìn ô **In hoá đơn khi thu** và chữ trên nút thu.
2. Chọn Tiền mặt, bấm nút **Đã nhận … & in hoá đơn**.

Đạt: ô đã tích sẵn; thu xong thì cửa sổ in hiện ra ngay (ở quán máy in tự chạy, không hiện cửa sổ); tờ giấy có khung **ĐÃ THANH TOÁN** dưới chữ HOÁ ĐƠN, có tiền mặt, tiền thối nếu có.

## Test 2 — Thu mà không in
1. Mở bàn khác, **Thanh toán**, bỏ tích **In hoá đơn khi thu**, bấm thu.
2. Mở tiếp một bàn nữa, **Thanh toán**.

Đạt: nút đổi thành "…, không in", thu xong không in; sang bàn sau ô lại tích sẵn.

## Test 3 — In tạm tính, rồi thu ngay
1. Ở màn Thanh toán bấm **In tạm tính**, đóng cửa sổ in, bấm nút thu.
2. Nhìn hai tờ.

Đạt: ra đủ hai tờ; tờ tạm tính KHÔNG có khung ĐÃ THANH TOÁN, tờ sau có.

## Test 4 — Ghi nợ
1. **Thanh toán** → **Ghi nợ**, chọn hoặc thêm khách nợ, bấm thu.

Đạt: tờ giấy ghi **GHI NỢ** kèm số tiền, không ghi ĐÃ THANH TOÁN.

## Test 5 — Bàn hết hạn chưa thu
1. POS, xem **Sơ đồ**: không còn dải đỏ ngang trên đầu; hàng nút trên cùng có **Chưa thu 9**.
2. Bấm **Chưa thu**. Bấm lại dòng đỏ đầu cột phải để thu gọn.
3. Chọn một bàn trong danh sách, thu tiền.

Đạt: danh sách chia theo ngày, mỗi bàn một dòng, dài thì cuộn trong khung; thu xong số giảm còn 8.

## Test 6 — Cột Việc cần xử lý
1. Nhìn các thẻ khách đặt: mỗi khách hai dòng và một nút **Khách đã đến**.
2. Bấm vào chữ của một thẻ.
3. Bấm **Khách đã đến** ở một thẻ.

Đạt: bấm vào chữ thì mở ra Sửa món / Chọn món, Chi tiết (khách trễ hoặc sắp đến có thêm Hoãn nhắc); bấm lần nữa thì gọn lại. Khách đã đến vẫn chạy như cũ.

## Test 7 — Nhân viên xem món khách đặt trước
1. Cửa sổ nhân viên: tab **Đặt trước**, xem **Theo bàn** rồi **Gom món**.
2. Ở POS, mở thẻ Cô Lan, **Chọn món**, lưu. Nhìn lại cửa sổ nhân viên.
3. Ở POS bấm **Khách đã đến** cho một khách. Nhìn lại cửa sổ nhân viên.

Đạt: thấy giờ, bàn, món, ghi chú khi khách CHƯA đến; không có số điện thoại, không có giá; Gom món cộng đúng tổng từng món; đổi ở POS thì màn nhân viên tự đổi trong vài giây; khách đã đến thì rời danh sách.
