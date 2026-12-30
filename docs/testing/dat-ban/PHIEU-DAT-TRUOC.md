# Phiếu món đặt trước: 2 liên, tên khách, bàn, giờ đến

**Trạng thái:** anh Tú PASS Test 1–4 ngày 2026-12-30; mig 173 đã áp prod.

**Trước khi test:** bản web mới và migration 173 phải có trên môi trường test. Thiếu migration 173 thì phiếu ở Test 1–2 ghi "Chưa xếp bàn".

## Test 1 — Chọn món cho khách đặt trước, in ngay trong hộp
1. POS → tạo đặt bàn (tên khách, số khách, giờ đến), chọn bàn → **Chọn món** → chọn vài món → **Lưu & in 2 liên**.
   - [ ] Hộp đóng, ra 2 liên: PHIẾU BẾP và phiếu bàn (có ô ☐).
   - [ ] Cả hai liên có khung **KHÁCH ĐẾN giờ · ngày**, tên khách, số khách, và đúng số bàn đã xếp.
2. Làm lại với đặt bàn khác, bấm **Lưu, không in**.
   - [ ] Món được lưu, không ra phiếu. Khung đặt bàn vẫn có **Duyệt & in 2 liên**.

## Test 2 — Sửa món và in lại
1. **Thêm / sửa món** → thêm một món → **Lưu & in 2 liên**.
   - [ ] Ra 2 liên, liên bếp ghi PHIẾU ĐIỀU CHỈNH, vẫn đủ tên, bàn, giờ đến.
2. **In lại phiếu**, nhập lý do.
   - [ ] Ra 2 liên có chữ IN LẠI.

## Test 3 — Bấm "Khách đã đến" sớm rồi thêm món
1. Đặt bàn hẹn sau 1–2 tiếng → **Khách đã đến · mở mâm** → **Gọi thêm món** → **Thêm & in 2 liên**.
   - [ ] Ra 2 liên, cả hai có khung KHÁCH ĐẾN, tên khách, số bàn.
2. Tab **Lịch sử** → **In lại**.
   - [ ] Ra 2 liên.

## Test 4 — Bàn thường
1. Khách lẻ hoặc bàn đang ngồi → **Gọi thêm món** → **Thêm & in 2 liên**.
   - [ ] Ra 2 liên, không có khung KHÁCH ĐẾN.
2. **Thêm, không in**.
   - [ ] Không ra phiếu.
3. Nhân viên gọi món → thu ngân **Duyệt & in bếp**.
   - [ ] Vẫn 2 liên như cũ.
