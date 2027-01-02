# Yên Garden: thao tác bàn, đổi bàn khách đặt, bàn mới đúng hàng, đơn mang về

Ngày: 2027-01-02. Trạng thái: **anh Tú đã duyệt 2027-01-02** qua ảnh ở `docs/design/yen-garden/thao-tac-ban/`, giữ ô Chuyển bàn cho khách đặt.

## 1. Vì sao làm

Giấy đề xuất của Yên Garden có 4 mục. Mục 1 (nhân viên thấy món đặt trước) đã xong. Anh Tú đã xác nhận ba mục còn lại:

| Mục | Nghĩa đã chốt |
|---|---|
| 2. Khách mang về | Thu ngân tạo đơn trên POS, thu ở quầy. Đồ mượn (bếp, nồi, muôi) chỉ **ghi lại**, không theo dõi trả, không cọc |
| 3. Đổi 2 mâm | **Chỉ khách chưa đến**: hai lượt đặt đổi bàn cho nhau, món đặt trước theo khách |
| 4. Lane | Bàn mới tạo không nằm đúng hàng/khu đã xếp trên sơ đồ |

Anh Tú yêu cầu thêm: làm lại giao diện chuyển bàn, ghép bàn, nhập bàn phía trên nút Bỏ bàn, vì hiện là các danh sách dài, khó hình dung.

**Thứ tự:** Đợt 1 = phần 3, 4, 5 dưới đây. Đợt 2 = phần 6 (mang về), làm sau khi Đợt 1 PASS.

**Không làm:** đổi chéo hai mâm đang ngồi; theo dõi trả đồ; tiền cọc; đổi luật tính tiền; đổi các nút Gộp bill / Ghép bàn ở thanh trên.

## 2. Các cách đã cân nhắc

**Giao diện thao tác bàn**
- A. Ô có hình, rồi bấm bàn ngay trên sơ đồ, xem lại rồi xác nhận. **Chọn**: thấy bàn thật đúng vị trí, không phải dò tên trong danh sách.
- B. Giữ danh sách, chỉ sửa chữ và khoảng cách. Rẻ hơn nhưng vẫn dài và khó hình dung.
- C. Kéo thả bàn. Dễ nhầm khi chạm, xung đột với kéo để cuộn/zoom sơ đồ.

**Đổi bàn hai khách đặt**
- A. Một RPC đổi trong một giao dịch. **Chọn**: hoặc đổi cả hai, hoặc không đổi gì.
- B. Gọi `reschedule_reservation` hai lần. Lần đầu luôn vướng vì khách kia còn giữ bàn; phải mượn bàn trung gian.

**Mang về**
- A. Dựa trên đặt bàn. **Chọn** (anh Tú đồng ý theo thứ tự em đề xuất).
- B. Loại đơn riêng không có bàn: phiên bắt buộc có bàn (`table_sessions.table_id` NOT NULL), phải sửa sâu phần thu tiền và báo cáo.
- C. Quán tự tạo khu "Mang về" và ghi tay. Dùng tạm được ngay, không có giờ lấy và đồ mượn.

## 3. Giao diện thao tác bàn (Đợt 1, chỉ web)

Thay `OtherActions` và `MoveTableControl` trong `bill-panel.tsx`. Ảnh 1–5.

**Khối trong hoá đơn**, luôn hiện, không phải mở ra:
- Ba ô bấm có hình: **Chuyển bàn** (Sang bàn trống), **Thêm bàn** (Ngồi rộng thêm), **Nhập bàn** (Chung hoá đơn).
- Dưới là **Nhả quyền gọi món** và **Bỏ bàn** (kiểu nguy hiểm), kèm dòng "Bỏ bàn: đóng bàn, không thu tiền". Hai nút này giữ nguyên xử lý và hộp hỏi lại hiện có.
- Đang chọn nhiều mâm: giữ như cũ, chỉ có "Bỏ chọn N mâm".
- Không có bàn đích hợp lệ: ô bị khoá, dòng phụ nói lý do ("Hết bàn trống", "Không có bàn khác").

**Chế độ chọn trên sơ đồ**, một kiểu trạng thái chung:
`{ kind: 'move'|'add'|'join'|'resMove'|'resSwap', sourceId, scope?, targetId? }`
- Bàn nguồn viền đen + nhãn "Đang chọn"; bàn hợp lệ viền cam nét đứt; bàn khác mờ và không bấm được; bàn đích viền cam liền + nhãn. Nhãn không được che tên bàn, tiền hay trạng thái, kể cả ô hẹp.
- Dải hướng dẫn phía trên có nút Huỷ. Esc cũng huỷ. Bấm bàn hợp lệ khác thì đổi bàn đích.
- Đang ở Timeline/Danh sách thì sang Sơ đồ, xong hoặc huỷ thì trả lại tab cũ (dùng lại `restoreView`). Khu có tab riêng (`areas`) vẫn chuyển tab được khi đang chọn.
- Loại trừ nhau với Gộp bill, Ghép bàn, Xếp bàn và chọn bàn cho đặt bàn.
- Cột phải: hình từ → đến, hậu quả, nút xác nhận ghi rõ ("Chuyển S31 sang H12"), "Huỷ, quay lại". Dưới `xl` là sheet đáy thấp để vẫn bấm được sơ đồ.
- Dữ liệu tự làm mới mà bàn đích hết hợp lệ: bỏ bàn đích và báo "Bàn H12 vừa có khách, chọn bàn khác". Bàn nguồn đã đóng: thoát chế độ chọn và báo.
- Xác nhận xong: chặn bấm đúp; lỗi thì ở lại và hiện lỗi; thành công thì toast và chọn mâm ở chỗ mới.

**Luật bàn hợp lệ**
- Chuyển, Thêm: dùng `moveTargets` (đã loại bàn đang được giữ cho khách đặt). Bàn có khách đặt muộn hơn vẫn chọn được, cột phải cảnh báo giờ khách đến thay cho hộp hỏi `laterReservationDialog`.
- Nhập: mọi phiên đang mở khác của quán. Mâm đích nhiều bàn thì bấm bàn nào cũng là cả mâm đó.
- Mâm nhiều bàn khi Chuyển: chọn thêm "Cả mâm / Chỉ S31 / Chỉ S32", mặc định "Cả mâm". Cả mâm dồn về **một** bàn trống như RPC hiện tại.

**Xử lý ở máy chủ không đổi:** dùng đúng `onMoveTable`, `onMoveTray`, `onAddTable`, `onMergeInto`. Cảnh báo giảm giá khi nhập mâm vẫn phải hiện trước khi xác nhận. Tiền hiển thị lấy từ số máy chủ đã trả; tổng sau khi nhập chỉ hiện khi cả hai mâm không có giảm giá, còn lại ghi "Tổng tính lại sau khi nhập".

## 4. Đổi bàn cho khách đặt chưa đến (Đợt 1, mig 175 + web)

Ảnh 6. Trong `reservation-detail.tsx` thêm mục **Đổi chỗ** với hai ô:
- **Đổi với khách khác**: đúng yêu cầu của quán.
- **Chuyển bàn** sang bàn trống: *đề xuất thêm của em, anh Tú đồng ý giữ*, dùng `reschedule_reservation` giữ nguyên giờ và số khách, lý do tự ghi "Thu ngân đổi bàn tại POS".

Điều kiện: đặt bàn `confirmed`, chưa có phiên, hẹn **trong hôm nay** (sơ đồ chỉ hiện khách đặt hôm nay; ngày khác vẫn đổi ở trang Đặt bàn). Một bàn có nhiều khách đặt trong ngày thì cột phải cho chọn đổi với ai. Khách đang có yêu cầu điều chỉnh chưa xử lý (`change_requested` trên UI) thì khoá cả hai ô, ghi "Xử lý yêu cầu điều chỉnh trước", vì `reschedule_reservation` sẽ xoá yêu cầu đó.

**RPC `swap_reservation_tables(p_reservation_a uuid, p_reservation_b uuid)`**, file riêng `175_swap_reservation_tables.sql`:
1. Từ chối hai id trùng nhau. Khoá hai đặt bàn theo thứ tự id tăng dần.
2. Kiểm cùng quán và quyền bằng `reservation_operator_actor_kind`; cả hai `confirmed`, `session_id IS NULL`, không có yêu cầu điều chỉnh, cùng ngày theo giờ VN, đều đang giữ ít nhất một bàn, hai bộ bàn không trùng hệt.
3. Đọc hai bộ bàn. Khoá mọi bàn liên quan theo thứ tự id trước khi sửa.
4. **Nhả cả hai bộ trước** rồi mới gọi `assign_reservation_tables` cho từng lượt với giờ và thời gian giữ của chính nó. Không nhả trước thì lượt đầu sẽ báo trùng với lượt kia.
5. Vướng khách đặt thứ ba hoặc bàn đang có khách ngồi: lỗi văng ra, cả giao dịch quay lại như cũ.
6. Ghi sự kiện cho cả hai bằng loại có sẵn `rescheduled_by_store` (không phải sửa CHECK), ghi chú "Đổi bàn với khách đặt khác tại POS". Không ghi tên khách kia vào lịch sử của khách này.
7. `REVOKE ALL … FROM PUBLIC, anon, authenticated` rồi `GRANT EXECUTE … TO authenticated`.

Món đặt trước gắn với đặt bàn nên tự theo khách. Phiếu bếp đã gửi in (có dòng trong `reservation_preorder_print_jobs`) thì màn xác nhận nhắc in lại; không tự in để khỏi ra hai phiếu cho một mâm.

Server action trả `{ ok, error }`, sau đó làm mới POS. Máy nhân viên đọc bàn từ đặt bàn nên đổi theo.

## 5. Bàn mới vào đúng hàng (Đợt 1, chỉ web)

Ảnh 7. Nguyên nhân: `addTable` / `addTablesBulk` không lưu toạ độ và `layoutTables` nhét bàn chưa có chỗ vào ô trống **đầu tiên từ góc trên trái**, trên mặt sàn chung là lẫn sang khu khác. Nguyên nhân này suy từ code, chưa đối chiếu sơ đồ thật của quán.

Sơ đồ Yên Garden xếp theo **cột dọc** (S11–S15 đi xuống, rồi S21–S25…, xem `YG` trong `floor-canvas.test.ts`), nên "đúng hàng" là nối tiếp theo **chiều của dãy**, không phải luôn sang phải.

Sửa vòng 2 của `layoutTables`; thứ tự ưu tiên cho một bàn chưa có chỗ:
1. Chiều của dãy = chiều gặp nhiều hơn giữa các bàn số liền nhau, cùng khu, cùng tiền tố chữ (S11→S12 đi xuống: dọc; sang phải: ngang). Chưa đoán được thì ngang.
2. Từ bàn cùng khu, cùng tiền tố, số lớn nhất nhưng nhỏ hơn nó (S35 → S34), đi theo chiều dãy tới ô trống đầu tiên. Gặp bàn khu khác hoặc hết lưới thì dừng.
3. Không được thì ô trống gần khu nhất; bằng nhau thì ưu tiên ô nối tiếp theo chiều dãy, rồi chiều kia, rồi trên và trái trước.
4. Khu chưa có bàn nào đã xếp: trên mặt sàn chung bắt đầu hàng mới dưới bàn thấp nhất; lưới theo khu thì giữ cách cũ.

Bàn mới xếp lần lượt theo tên nên thêm S35–S36 một lượt sẽ đứng liền nhau. Bàn **đã có toạ độ không bị dời**; bàn đã lưu sai chỗ thì quán kéo lại một lần ở Xếp bàn. Không được vượt `CANVAS_ROWS`; hết chỗ thì về ô trống đầu tiên, không bao giờ mất bàn.

## 6. Đơn mang về (Đợt 2, thiết kế chi tiết lại khi bắt đầu)

- Nút tạo đơn "Mang về" trên POS: tên, số điện thoại, giờ lấy, món, ô "Đồ mượn" ghi tự do.
- Lưu như một đặt bàn có loại `takeaway` và máy tự xếp vào bàn trống trong khu "Mang về" (MV1, MV2…).
- Dùng lại chọn món, in phiếu, thu tiền, báo cáo hiện có.
- POS, máy nhân viên và phiếu bếp đều hiện "MANG VỀ · lấy 18:30 · Chị Hoa" và "Mượn: 1 bếp, 1 nồi, 1 muôi".
- Cần quyết khi bắt đầu: hết bàn MV thì tự thêm hay báo; số khách của đơn mang về trong báo cáo.

## 7. Kiểm tra

- vitest: luật xếp chỗ (phần 5, cả hai kiểu lưu, thêm hàng loạt, hết chỗ, không dời bàn cũ); luật bàn hợp lệ và chuyển trạng thái của chế độ chọn; UI ba thao tác và hai ô Đổi chỗ.
- PGlite cho mig 175: đổi 1–1 và nhiều bàn; khác giờ; vướng khách thứ ba thì cả hai giữ nguyên; bàn đang có khách; khác quán; sai quyền; đã có phiên; đang có yêu cầu điều chỉnh; quyền anon.
- Docker: hai máy cùng đổi một lúc không kẹt khoá; chạy tay toàn bộ luồng; xem ở màn rộng, máy tính bảng và 375px.
- Chạy đủ `scripts/verify.d/*.sh`. Kiểm cả quán trả trước lẫn trả sau.
- Checklist cho anh Tú: `docs/testing/thao-tac-ban/`.
- **Mig 175 và web chỉ lên production sau khi anh PASS và duyệt riêng từng việc.** Áp mig trước, web sau.

## 8. Mặc định em tự chọn

Tên "Nhập bàn" để khác "Gộp bill" và "Ghép bàn"; mặc định "Cả mâm"; không tự in lại phiếu bếp; chỉ đổi khách đặt cùng ngày. Tên khách, tiền và sơ đồ trong ảnh đều là số giả.
