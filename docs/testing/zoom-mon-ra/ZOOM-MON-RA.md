# Thu phóng sơ đồ, món đã ra, họ tên nhân viên — bài test (trong Docker)

**Trạng thái: anh Tú PASS hết Test 1–7 trong Docker và PASS trên mevo.vn (2026-12-30); PASS Test 8 trong Docker, anh duyệt đưa lên mevo.vn (2026-12-30).** Migration 172 đã áp lên máy chủ thật 2026-12-30 14:58 (anh Tú duyệt); web lên mevo.vn 2026-12-30 (anh Tú duyệt). Quay lui web: trỏ mevo.vn về dpl_8MaKwDoA66EFVBQiKbZt3bakqnsL (trước Test 8) hoặc dpl_9pHhazW4ayeRgmeh4jn6RQuyjPGj (trước cả đợt) trên Vercel, cơ sở dữ liệu để yên.
Bản thử dùng quán giả "Quán thử", bấm thoải mái, không ảnh hưởng quán nào.

- **Cửa sổ POS** (Chrome thường): http://localhost:3055/admin/pos, đăng nhập `nguoi1@thu.test`
- **Cửa sổ nhân viên** (Chrome ẩn danh, Ctrl+Shift+N): http://localhost:3055/staff/tables, đăng nhập `nguoi3@thu.test`
- Mật khẩu ghi ở dòng `MK=` trong `scripts/thu-tai/web.sh`

Trang không mở được thì mở Docker Desktop rồi chạy lệnh này trong PowerShell (khoảng 2 phút, dữ liệu làm mới từ đầu):
```powershell
& "C:\Program Files\Git\bin\bash.exe" D:/Code/mevo/.claude/worktrees/zoom-mon-ra/scripts/thu-tai/mo-thu.sh
```
Chạy lại bằng lệnh này thì `nguoi3` tên là "Người 3". Muốn làm lại Test 1 thì vào POS → Nhân viên, đổi tên người đó thành "Nhân viên 1".

## Test 1 — Hỏi họ tên thật
1. Cửa sổ nhân viên: đăng nhập `nguoi3@thu.test` (đang tên "Nhân viên 1").
2. Thử bấm Esc, bấm ra ngoài hộp. Thử lưu tên "NV1".
3. Gõ họ tên thật, bấm **Lưu tên**, rồi tải lại trang.

Đạt: hộp hỏi tên không tắt được khi chưa trả lời, không nhận "NV1", lưu xong tải lại không hỏi nữa. `nguoi1` (chủ quán) không bị hỏi.

## Test 2 — Màn nhân viên gọn lại
1. Tab **Đang xử lý**: nhìn các thẻ đơn.
2. Tab **Bàn**: nhìn cuối mỗi thẻ và từng dòng món.

Đạt: không còn nhãn "Trả sau · chưa thu", không còn nút in, không còn chữ "Thu tiền ở POS (Thanh toán)". Mỗi món có hai nút chỉ có hình: tay bưng khay (đã ra) và dấu X đỏ (xin huỷ).

## Test 3 — Xác nhận món đã ra
1. Tab **Bàn**: bấm nút tay bưng khay ở vài món của một bàn.
2. Bấm lại một món vừa xác nhận để bỏ.
3. Ở POS, tăng số lượng một món đã ra.
4. Bấm dấu X đỏ ở một món.

Đạt: món đã ra có dấu tích xanh, giờ và tên người bấm (tên vừa đặt ở Test 1); cuối thẻ đếm "Đã ra 3/8 món"; bấm lại thì về chưa ra; món bị tăng số lượng tự về chưa ra; dấu X vẫn mở hộp xin huỷ như cũ. Tiền của bàn không đổi.

## Test 4 — Thu phóng sơ đồ
1. POS → **Sơ đồ**: bấm kính lúp trừ và cộng ở góc trên bên phải.
2. Chỉnh cỡ vừa ý, tải lại trang.
3. Bấm vào một bàn khi đang ở cỡ khác 100%.
4. Bấm vào số phần trăm.

Đạt: sơ đồ co giãn mượt từ 50% tới 150%, tải lại vẫn giữ cỡ, bấm bàn mở đúng bill, bấm số phần trăm thì về 100%. Mỗi máy nhớ cỡ riêng.

## Test 5 — Bàn đang phụ trách
1. Cửa sổ nhân viên, tab **Đặt món**: gọi một món cho bàn B20, rồi mở tab **Bàn**.
2. Kéo xuống một bàn khác, bấm đã ra một món (làm hộ).
3. Đăng nhập nguoi4@thu.test, mở tab **Bàn**.

Đạt: B20 lên đầu và có nhãn Đang phụ trách; bàn làm hộ cũng có nhãn, lúc đang bấm thì đứng yên, lần mở tab sau mới lên ngay dưới B20; nguoi4 không thấy nhãn ở hai bàn đó.

## Test 6 — Thẻ bàn ghi tên người phụ trách
1. nguoi3 gọi món cho một bàn ở tab **Đặt món**.
2. nguoi4 mở tab **Bàn**, tìm bàn đó, rồi bấm đã ra một món của bàn đó.

Đạt: nguoi4 thấy tên gọi của nguoi3 kèm đang phụ trách; bấm xong thì thẻ ghi Đang phụ trách cùng người kia, trên máy cả hai. Bàn chưa ai đụng ghi Chưa ai phụ trách. Thẻ không còn dòng chưa có máy giữ bàn.

## Test 7 — Người chưa có bàn
1. Đăng nhập nguoi6@thu.test (chưa đụng bàn nào), mở tab **Bàn**.
2. Bấm đã ra một món, xem thẻ có nhảy không, rồi sang tab khác và quay lại.

Đạt: bàn Chưa ai phụ trách nằm trên đầu; đang bấm thì thẻ đứng yên; quay lại thì bàn vừa bấm lên đầu.

## Test 8 — Món đã ra không xin huỷ được nữa
1. Cửa sổ nhân viên, tab **Bàn**: bấm đã ra một món.
2. Bấm lại món đó để bỏ xác nhận.

Đạt: đã ra thì dấu X đỏ của món đó biến mất, nút đã ra đứng yên chỗ cũ; bỏ xác nhận thì dấu X hiện lại; món khác không đổi.

## Lưu ý khi đưa lên máy chủ thật (phải hỏi anh Tú duyệt từng bước)
- Thứ tự: sao lưu → mig 172 → web. Web lên trước cũng không hỏng: nút "đã ra" tự ẩn cho tới khi có mig 172.
- Nhánh này nối tiếp `feat/lop-doc-moi`, nên chỉ lên mevo.vn cùng lúc hoặc sau lớp đọc mới.
- Gỡ lại: `supabase/quay-lui/172.sql` (không đụng đơn, tiền).
- Tài khoản nhân viên Bảo Lương dùng cho bài trình duyệt tự động phải có họ tên thật trước, không thì hộp hỏi tên che mất màn hình.
