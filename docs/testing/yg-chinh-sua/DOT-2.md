# Yên Garden chỉnh sửa sau cài đặt — Đợt 2: sơ đồ theo làn, tên khách, ghi chú bàn

**Trước khi test:** migration 159–164 đã áp lên DB (2026-12-28). Test trên **Bảo Lương** bằng bản web của nhánh
(`http://localhost:3000`), xong thì đóng bàn test. mevo.vn vẫn là bản cũ tới khi anh cho lên.

**Kết quả:** anh Tú PASS Test 1–6 (2026-12-28), Test 7 và 8 (2026-12-30).

**Agent đã chạy:** unit test, test DB, test đua trên Postgres thật và bài trình duyệt trên Bảo Lương (số liệu ở cuối trang).
Phần anh xem chủ yếu là **nhìn có dễ đọc không** và **thao tác có thuận tay không**.

## Test 1 — Sơ đồ hiện đúng làn đã sắp xếp
1. Mở POS → **Sơ đồ**, khu **Tất cả**, bộ lọc **Tất cả**.
   - [ ] Tên khu viết dọc bên trái. Bàn nằm đúng hàng, đúng cột như trong **Xếp bàn**.
   - [ ] Vạch đậm giữa hai khu, vạch mảnh giữa hai làn trong cùng khu.
2. *(Bỏ mục này: màn Xếp bàn được làm lại, xem Test 7.)*
3. Bấm lọc **Trống**, rồi **Có khách**.
   - [ ] Các ô xếp liền nhau như trước, đỉnh ô ghi tên khu.
4. Trên màn quầy 1920×1080, đứng ở chỗ thu ngân.
   - [ ] Đọc rõ số bàn, tiền, trạng thái. Chữ ngắn "Phục vụ", "Duyệt · 2", "Trễ" vẫn hiểu ngay.

## Test 2 — Tên khách và ghi chú ở POS
1. Mở một bàn **Khách lẻ**, bấm **bút chì** cạnh tên bàn ở đầu hoá đơn.
   - [ ] Hộp "Tên khách và ghi chú" hiện giữa màn hình.
2. Gõ tên và ghi chú, bấm **Lưu**.
   - [ ] Tên hiện ở đỉnh ô trên Sơ đồ, trên Timeline và đầu hoá đơn. Có biểu tượng tờ giấy; rê chuột đọc được ghi chú.
3. Bấm **In tạm tính**, rồi thêm một món bằng **Thêm & in phiếu bếp**.
   - [ ] Bill và phiếu bếp **không có** ghi chú.
4. Xoá trống tên và ghi chú, Lưu.
   - [ ] Tên và biểu tượng biến mất.

## Test 3 — Bàn có đặt trước
1. Tạo đặt bàn có tên, 6 khách, giờ gần. Xem ô bàn trên Sơ đồ.
   - [ ] Ô đổi màu, có đồng hồ và giờ đặt, tên khách kèm (6K).
2. Bấm **Khách đã đến**.
   - [ ] Ô thành "Phục vụ", vẫn đúng tên và số khách, cả Sơ đồ lẫn Timeline.
3. Bấm bút chì, sửa tên khác, Lưu.
   - [ ] Hiện tên mới, số khách giữ nguyên.
4. Xoá trống tên, Lưu.
   - [ ] Tên quay về tên người đặt.

## Test 4 — Màn nhân viên (điện thoại)
1. Vào **Bàn**, ở bàn đang phục vụ bấm **Thao tác khác** → **Tên khách và ghi chú**.
   - [ ] Gõ và lưu được bằng một tay. POS thấy tên, ghi chú mới sau vài giây.
2. POS sửa **tên**, điện thoại đang mở hộp thì sửa **ghi chú** rồi lưu.
   - [ ] Cả hai đều còn, không đè nhau.

## Test 5 — Nhập mâm không mất tên khách
1. Bàn A có đặt trước (tên, 6 khách). Bàn B là khách lẻ, có ghi chú. Nhập A vào mâm của B.
   - [ ] Mâm hiện tên và (6K) của A, ghi chú của B, đủ món hai bàn.
2. Hai bàn đều có ghi chú, nhập vào nhau.
   - [ ] Ghi chú nối lại, cách nhau dấu "·".
3. Thu tiền mâm, xem **Hoá đơn**.
   - [ ] Tên khách giống tên vừa hiện ở POS.

## Test 6 — Việc cũ không đổi
- [ ] **Ghép bàn**: chọn hai bàn trên Sơ đồ, ghép được.
- [ ] **Gộp bill**: chọn hai bàn có ghi chú. Đầu hoá đơn hiện ghi chú **từng bàn** ("Bàn 1: …"). Thu một lần, tiền đúng.
- [ ] **Đặt bàn**: chọn bàn ngay trên Sơ đồ.
- [ ] Phím **Esc** vẫn đóng các hộp như trước (hộp dùng chung vừa sửa: bấm Esc nhiều lần lúc đang lưu không làm hộp chết nữa).

## Test 7 — Xếp bàn trên một mặt sàn chung, tự kẻ vạch
**Kết quả 2026-12-30:** anh Tú báo PASS.

> Đã ghép vào nhánh (2026-12-28 chiều). Test trên Bảo Lương sẽ đổi sơ đồ của Bảo Lương; quán khác không ảnh hưởng.

1. Bấm **Xếp bàn**.
   - [x] Thấy toàn bộ bàn của mọi khu cùng lúc, có hai nút **Kéo bàn** và **Kẻ vạch**.
2. Kéo vài bàn để một khu đứng thành cột dọc. Thả một bàn lên bàn khác.
   - [x] Kéo đi đâu cũng được, kể cả sang chỗ của khu khác. Thả lên bàn khác thì hai bàn đổi chỗ. Bàn vẫn thuộc khu cũ.
3. Bấm **Kẻ vạch**, kéo dọc theo khe giữa hai cột, rồi kéo ngang giữa hai hàng.
   - [x] Đang kéo thấy vạch cam. Thả tay thì có vạch và chỗ đó giãn ra thành lối đi.
4. Bấm vào một vạch.
   - [x] Vạch đó mất, vạch khác còn nguyên.
5. Bấm **Hủy chỉnh sửa**, mở lại Xếp bàn.
   - [x] Mọi thứ như trước khi sửa.
6. Xếp lại, kẻ vạch, bấm **Lưu sơ đồ**.
   - [x] Báo "Đã lưu sơ đồ". Màn bán hàng hiện y như vừa xếp, tên khu nằm phía trên từng khu.
7. Lọc **Trống**, chọn một khu, rồi bỏ lọc.
   - [x] Đang lọc thì ô xếp liền theo tên bàn; bỏ lọc thì về đúng chỗ đã xếp.
8. Nếu quán dùng màn cảm ứng: kéo bàn và kẻ vạch bằng ngón tay, rồi bấm xoá vạch.
   - [x] Làm được hết. Nếu bấm lần đầu vạch không mất, phải bấm lần hai, thì báo tôi.

**Biết trước:** lần đầu mở, bàn xếp ngang theo khu như cũ. Lưu luôn mà chưa kéo gì thì sơ đồ cao hơn trước, có thể phải cuộn. Xếp dọc
kiểu Yên Garden (8 cột × 6 hàng) cao 780px, vừa vùng bàn 786px của màn 1920×1080 (đo trên trang mẫu, chưa đo trên POS thật).

## Test 8 — Thanh trên POS nằm một hàng
**Kết quả 2026-12-30:** anh Tú báo PASS.

Màn 1920, phóng to 100%, đăng nhập **chủ quán Bảo Lương**, tab Sơ đồ, đang có từ 2 mâm mở.
- [x] Ô ngày chỉ còn ngày, không còn chữ "Phục vụ cả ngày".
- [x] Đủ 5 nút Đặt bàn, Khách lẻ, Gộp bill, Ghép bàn, Xếp bàn, nằm **cùng hàng** với chữ MEVO POS.

**Biết trước:** vẫn rớt dòng khi màn hẹp hơn khoảng 1840px, khi quán đặt giờ phục vụ (ô ngày hiện "Ca 17:00–23:00"), hoặc lúc mất mạng.

## Agent đã đo
- Màn 1920×1080: vùng bàn cao 786px, bố cục 6 làn của Yên Garden cần 781px → **đủ 36 bàn, không cuộn**. Số này tính trên khu thử ở
  Bảo Lương; đo thật trên Yên Garden sau khi xếp lại bàn. Chỉ dư 5px: phóng to trình duyệt trên 100% là phải cuộn.
- Ô 106–117px: số bàn, tiền (tới 12.500.000đ), số lượt chờ không bị cắt. Tên khách dài thì bị cắt, rê chuột xem đủ.

## Biết trước, chưa sửa
- Mở POS trên **điện thoại** khi có bàn đang ngồi thì phần đầu trang chiếm gần hết màn. Có từ trước; nhân viên dùng màn **Bàn**.
- Ghi chú hai bàn nối lại dài quá 200 ký tự thì phần cuối bị cắt.
- Hai người cùng sửa **một ô ghi chú** của cùng một bàn: người lưu sau đè người lưu trước, không báo.
- Gộp bill một bàn đặt trước với một bàn gõ tên tay: trang Hoá đơn có thể ghi tên của bàn này với số khách của bàn kia. Tiền không sai.
- Màn chọn cách trả tiền và khối "Bàn hết hạn còn tiền chưa thu" chưa hiện tên khách.
