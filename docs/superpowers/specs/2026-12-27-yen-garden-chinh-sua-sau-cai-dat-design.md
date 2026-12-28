# Yên Garden: 10 chỉnh sửa sau khi cài đặt + 2 nút thêm món + tốc độ tải trang

Ngày: 2026-12-27 · Trạng thái: anh Tú DUYỆT 2026-12-27 (bill không in lý do) · Nguồn: tờ giấy của quán + trả lời của anh Tú ngày 2026-12-27.

Ký hiệu: **[Quán]** = quán / anh Tú đã nói. **[Đề xuất]** = người thiết kế thêm, anh Tú sửa được.

## 1. Vì sao

Quán bán thật trên POS từ 25/12 và còn chưa quen phần mềm (nhiều bàn bị bấm Bỏ bàn, anh Tú đã biết, không sao). Thu ngân phải gõ và
bấm nhiều (lý do bỏ món, món trùng tách dòng), khó nhìn bàn nào của khách nào, sơ đồ không giống quán thật, bếp chưa có máy in riêng
nên phiếu bếp phải in ở quầy rồi mang vào.

**Đạt khi:** thu ngân làm các việc trên không cần bàn phím hoặc chỉ cần một lần bấm; sơ đồ nhìn giống quán; chủ quán xem lại
được bàn đã bỏ; mở trang thấy phản hồi ngay.

**Không làm trong đợt này:** gọi món nhanh bằng ô tìm trong hoá đơn (ô tìm chỉ để tìm món ĐÃ gọi); chỉnh mẫu phiếu bếp / phiếu
bàn; logo trên bill; lý do khi bỏ bàn; đổi cách tính tiền; đổi Mini App.

**Không được xảy ra:** sai tổng tiền; bếp nhận lại phần món cũ khi khách gọi thêm; bill in khác hôm nay khi quán chưa chỉnh gì (trừ phần lý do ở 4.4).

## 2. Hiện trạng cần biết

- Yên Garden: `print_mode = 'browser'`, một máy in ở quầy; trạm Bếp chưa có máy. Cả hai kênh đơn đều qua thu ngân duyệt.
- `pos_add_manual_items` / `pos_walk_in_order` tạo đơn `order_source = 'pos'`, không in gì.
- Bỏ món dùng `confirm()` + `prompt()` của trình duyệt (`dieuChinh` trong `bill-panel.tsx`), không in gì.
- `list_open_table_sessions` là nguồn duy nhất của ô bàn + khung hoá đơn; chưa trả tên khách, ghi chú, người gọi.
- Bill in (`get_sessions_bill`) đã gộp món trùng; màn POS thì chưa.
- Toạ độ bàn lưu ở `tables.pos_x / pos_y` theo từng khu, lưới 12 cột. Sơ đồ hiện bỏ toạ độ, xếp liền mọi bàn.
- Yên Garden: VIP 3 bàn (dọc), N 11 bàn một hàng, S 14 bàn (S11–S32 chung một hàng, S33–S34 hàng dưới), T 8 bàn một hàng.
- Bỏ bàn (`staff_reset`) chuyển đơn `pending` / `confirmed` CHƯA thu sang `cancelled`, giữ nguyên `total_amount`, món, `closed_by`,
  `closed_at`. Đơn `cooking` / `ready` và đơn đã thu giữ nguyên trạng thái.
  Lượt bị từ chối cũng `cancelled` nhưng có `rejected_at`.

## 3. Các cách làm đã cân nhắc

| Việc | Chọn | Không chọn, vì sao |
|---|---|---|
| Món trùng trong hoá đơn | Gộp lúc **hiển thị**, dữ liệu vẫn theo lượt | Cộng thẳng vào dòng cũ trong DB: mất dấu ai gọi lượt nào (4.7), phiếu bếp không biết phần nào mới |
| NV xin huỷ món | Bảng yêu cầu riêng, duyệt thì gọi lại RPC bỏ món / sửa số lượng đang có | Cho NV bỏ món rồi thu ngân hoàn lại: tiền đổi trước khi có người duyệt |
| Sơ đồ theo làn | Mỗi hàng `pos_y` trong khu là một làn | Thêm khái niệm "làn" riêng: quán phải cài thêm một lần nữa trong khi đã có Sắp xếp bàn |
| Mẫu bill | Danh sách khối, kéo thứ tự, chọn cỡ / đậm / căn | Trình kéo thả tự do từng điểm: khó dùng, dễ vỡ trên giấy 80mm |
| Tốc độ | Hiện khung ngay + dữ liệu chảy vào sau + tải trước khi rê/chạm | Lưu báo cáo tính sẵn: số tiền có thể cũ; chỉ xét lại nếu đo xong vẫn chậm |

## 4. Thiết kế từng việc

### 4.1 Hai nút ở hộp thêm món [Quán]

Chân hộp `ManualOrderSheet` (Thêm món tay, Gọi món ở bàn trống, Khách lẻ; KHÔNG áp cho chế độ `preorder`):

```
Tạm tính                                   15.000đ
[ Thêm, không in ]      [ Thêm & in phiếu bếp ]
```

- "Thêm & in phiếu bếp": lưu xong thì in **một** phiếu bếp chỉ gồm món vừa thêm, ra máy in quầy để mang vào bếp.
- **[Đề xuất]** Không in kèm phiếu bàn: quán chỉ cần tờ mang vào bếp.
- `PrintRequest` loại `order` thêm `slip?: 'kitchen'`. Trình duyệt: `/print/order?id=…&slip=kitchen`. Phần mềm in: chỉ xếp
  `kitchen_ticket`, giữ nguyên khoá chống trùng hiện có; trạm chưa có máy thì theo cách xử lý hiện tại của phần mềm in.
- Lưu xong luôn đóng hộp và báo "Đã thêm món. Không thấy phiếu ra thì bấm In lại ở tab Lịch sử". Không được làm thu ngân tưởng chưa
  thêm rồi bấm lại. In bằng trình duyệt KHÔNG biết được hết giấy hay máy in tắt; chỉ báo lỗi khi trang phiếu không tải được hoặc phần
  mềm in từ chối xếp hàng.
- **[Đề xuất]** "In lại" ở tab Lịch sử: đơn thu ngân ghi tay chỉ ra phiếu bếp; đơn khác vẫn ra 2 liên như nay. Mọi phiếu in lại phải có chữ
  "IN LẠI" ở cả hai chế độ in (chế độ trình duyệt hiện chưa có), để bếp không nấu hai lần.
- Bấm đúp / gửi lại sau mất mạng: vẫn một `client_request_id`, không tạo món trùng.
- Dòng mô tả hộp đổi theo: bỏ câu "không gửi thông báo bếp".
- Nhãn nguồn trên phiếu bếp của đơn `pos` đang rơi vào "Khách tự gọi" → sửa thành "Thu ngân: <tên>" (xem 4.7).

### 4.2 Tên khách (gạch 1) [Quán: trên ô bàn và đầu hoá đơn]

- Cột mới `table_sessions.customer_name` (≤ 60 ký tự, null được).
- Tên hiện = tên gõ tay ở phiên, không có thì tên trong đặt bàn đã gắn phiên (`reservations.session_id`). Không chép lúc khách đến.
- **[Đề xuất]** Khách vãng lai: thu ngân bấm bút chì ở đầu hoá đơn để gõ; không bắt buộc.
- **[Quán, anh Tú 2026-12-28, làm luôn ở Đợt 1]** Bàn đã có khách đặt cho hôm nay đổi màu ngay khi đặt xong, hiện đồng hồ + giờ đặt + tên khách.
  Chỉ là hiển thị: luật giữ bàn vẫn từ 60 phút trước giờ đến.
- **[Quán, anh Tú 2026-12-28, làm luôn ở Đợt 1]** Khách đặt đã đến: bàn là "Đang phục vụ" dù chưa gọi món; tên + số khách hiện ở ô Sơ đồ,
  Timeline, Danh sách, đầu hoá đơn. Nguồn: `guest_name`, `party_size` của `list_open_table_sessions` (mig 158), giao diện đọc qua
  `lib/session-guest.ts`. Đợt 2 chỉ còn thêm tên gõ tay: trong hàm đó đổi thành `COALESCE(tên gõ tay, tên đặt bàn)`; giao diện không phải sửa.
  Nhập mâm (`close_reason = 'merged'`) hiện làm mất tên đặt bàn của mâm nguồn, Đợt 2 xử lý luôn.

### 4.3 Ghi chú bàn (gạch 2) [Quán: bàn đang ngồi]

- Cột mới `table_sessions.note` (≤ 200 ký tự). Sửa cùng chỗ với tên khách.
- Đầu hoá đơn hiện đủ ghi chú; ô bàn hiện biểu tượng ghi chú, rê vào thấy nội dung.
- **[Đề xuất]** Thu ngân, quản lý, chủ quán và nhân viên phục vụ đều sửa được cả tên khách lẫn ghi chú (nhân viên ở màn Bàn). Không in lên
  bill hay phiếu bếp.
- RPC mới `set_session_info(p_session_id, p_customer_name, p_note)`: kiểm quyền theo quán, khoá phiên, chỉ phiên đang mở.
- Nhập mâm (`merge_session_into_tray`): mâm đích thiếu tên thì lấy tên mâm nguồn; ghi chú hai bên nối bằng " · ", cắt ở 200.
- Chuyển bàn: giữ nguyên vì cùng phiên. Gộp bill để thu: hiện tên từng mâm như nhãn bàn hiện nay.

### 4.4 Hộp lý do bỏ món (gạch 3) [Quán]

Hộp ở giữa màn hình, thay `confirm()` + `prompt()`:

```
Bỏ món: Lạc rang ×1
[Hết đồ] [Khách đổi ý] [Khách gọi nhầm] [Nhân viên bấm nhầm] [Lâu quá, khách không đợi] [Lý do khác…]
                         [Đóng]  [Bỏ món]  [Bỏ & in phiếu huỷ]
```

- Bấm lý do là chọn, không cần bàn phím. "Lý do khác…" mới mở ô gõ. Phải chọn một lý do mới bấm được.
- Hai chữ đầu là của quán; các chữ sau là **[Đề xuất]**. Danh sách cố định trong code, đặt cạnh `REJECT_REASONS`.
- **[Đề xuất]** Tặng món dùng cùng hộp với lý do riêng: "Khách quen", "Món ra chậm", "Món lỗi", "Sinh nhật", "Lý do khác…"; không có nút in.
- Nút "Bỏ & in phiếu huỷ" có từ Đợt 3 (cần phiếu ở 4.5); Đợt 1 chỉ có "Bỏ món".
- **[Đề xuất]** Thu ngân giảm số lượng (5 → 3) ở hộp Số lượng cũng có nút "Lưu & in phiếu huỷ" từ Đợt 3. Tăng số lượng thì không.
- **[Quán, anh Tú chốt 2026-12-27, sửa 2026-12-28]** Bill khách KHÔNG in lý do, KHÔNG in món đã bỏ; món tặng ghi "TẶNG" 0đ, điều chỉnh số lượng chỉ ghi cũ → mới.
  Lý do vẫn có ở POS và báo cáo. Đây là khác biệt DUY NHẤT so với bill hôm nay; làm trong Đợt 1, cùng lúc lý do thành bắt buộc.

### 4.5 Nhân viên xin huỷ món (gạch 4) [Quán: NV xin; thu ngân, quản lý, chủ quán duyệt]

**Luồng**
1. Màn Bàn của nhân viên: mỗi món đã gọi có nút "Xin huỷ" → chọn số lượng (mặc định cả dòng) + lý do bấm sẵn → Gửi.
2. Món đó ở POS và ở màn nhân viên có nhãn "Đang xin huỷ". Tiền CHƯA đổi.
3. POS: thêm việc loại "Xin huỷ món" trong "Việc cần xử lý" (lọc cùng nhóm Lượt món), có chuông như lượt gọi mới. Nội dung: bàn,
   món, số lượng, lý do, tên nhân viên, giờ.
4. Thu ngân bấm: **Không duyệt** / **Duyệt** / **Duyệt & in phiếu huỷ**.
5. Màn nhân viên hiện "Đã huỷ" hoặc "Không được duyệt".

**Luật**
- Bảng mới `order_item_void_requests`: quán, phiên, đơn, món, số lượng xin, lý do, người xin, giờ xin, trạng thái
  (`pending / approved / rejected`), người xử lý, giờ xử lý. Mỗi món tối đa một yêu cầu `pending` (chỉ mục duy nhất).
- Đọc theo quán bằng RLS như `service_requests`; ghi CHỈ qua RPC `SECURITY DEFINER`.
- Duyệt trong một giao dịch: xin cả dòng → `pos_void_order_item`; xin một phần → `pos_set_order_item_quantity`. Lý do ghi vào lịch sử
  như thu ngân tự bỏ. Khoá phiên trước, đơn sau.
- Đơn đã thu, đã huỷ, món đã bỏ, hoặc số lượng hiện tại nhỏ hơn số xin → không duyệt được, báo rõ "Món đã thay đổi, xem lại bill".
- Bàn đã thu / đã bỏ thì yêu cầu `pending` không hiện nữa. **[Đề xuất]** Thu tiền khi còn yêu cầu chờ: màn Thanh toán hiện cảnh báo
  "Còn N món đang xin huỷ", không chặn. Không sửa `collect_table_bill`.
- Nhân viên không tự bỏ món được ở bất kỳ đường nào.

**Phiếu huỷ** [Đề xuất]
- Phiếu nhỏ tiêu đề "HUỶ MÓN": bàn, món ×số lượng huỷ, lý do, người xin, người duyệt, giờ. Quán in một nơi: ra máy quầy để mang vào.
  Quán dùng phần mềm in: ra trạm của món đó.
- Loại in mới `void_slip` cho cả hai chế độ in; phải nới ràng buộc `print_jobs_kind_check` và thêm nhánh ở `/print/agent/[jobId]`.
- Số liệu đọc từ DB (món đã bỏ hoặc dòng lịch sử sửa số lượng), không nhận từ địa chỉ trang.

### 4.6 Món trùng (gạch 5) + ô tìm (gạch 6) [Quán]

**Lúc đang chọn:** bấm lại cùng món, cùng loại, cùng topping, cùng ghi chú → tăng số lượng. Màn gọi món của nhân viên đã làm vậy với món
đơn giản; chỉ sửa hộp ở POS.

**Trong tab Hoá đơn:**

```
[ Tìm món đã gọi…                    ]
TÊN MÓN                 SL   THÀNH TIỀN
Bia hơi                 x5     75.000đ  ⌄   ← gọi 2 lượt
   Lượt #01 · 18:05 · Lan     x2     ⋮
   Lượt #03 · 19:20 · Hùng    x3     ⋮
Lạc rang                x1     15.000đ  ⋮
```

- Gộp khi cùng tên (đã gồm loại), cùng đơn giá, cùng topping và chưa bị bỏ / tặng. Món đã bỏ, đã tặng đứng dòng riêng.
- Dòng chỉ có một lượt: menu ⋮ như hiện nay. Dòng gộp: bấm mở ra từng lượt, sửa / bỏ / tặng ở đúng lượt.
- Tiền dòng gộp = tổng `lineAmount` từng lượt; tổng bill vẫn lấy của server.
- Bill nhiều mâm: gộp trong từng mâm, không trộn hai mâm.
- Nút in món đặt trước đang nằm ở đầu lượt trong tab này → đưa thành một dòng riêng trên danh sách, không được mất.
- Thứ tự theo lần gọi đầu tiên. Màn Thanh toán dùng cùng cách gộp.
- Ô tìm lọc ngay khi gõ, không cần dấu ("ga" ra "gà"), dùng lại `normalizeTableSearch`. Đang lọc thì ghi rõ "Đang hiện n/m món";
  tổng tiền không đổi theo lọc. Mở bàn khác thì xoá chữ tìm.
- **[Đề xuất]** Ô "Tìm món…" ở hộp thêm món cũng tìm không cần dấu.

### 4.7 Tên người gọi (gạch 7) [Quán: tab Lịch sử, lượt chờ duyệt, phiếu bếp/bar]

- `list_open_table_sessions` trả thêm `created_by_name` cho cả đơn thường và đơn bị từ chối.
- Tên = `mevo_operators.display_name`; trống thì tên vai trò ("Chủ quán"…). Không bao giờ hiện email. Hiện chỉ tài khoản chủ quán chưa có tên.
- Tab Lịch sử: "Lan · Lượt #03 · 19:20". Lượt chờ duyệt: "NV: Lan". Khách quét QR vẫn là "QR khách tại bàn".
- Phiếu bếp: "NV: Lan" thay "NV đặt hộ". `mevo_operators` chỉ cho mỗi người đọc dòng của mình, nên cần RPC hẹp trả tên người gọi của
  một đơn, kiểm đơn thuộc quán của người hỏi. Lỗi đọc tên thì in nhãn cũ, không chặn phiếu.

### 4.8 Sơ đồ theo làn (gạch 8) [Quán]

```
│VIP│ V1  V2  V3
════════════════════════════════
│ N │ N1  N2  N3  …  N11
════════════════════════════════
│   │ S11 S12 S13 S14 S15
│ S │ ─────────────────────
│   │ S21 S22 S23 S24 S25
│   │ ─────────────────────
│   │ S31 S32 S33 S34
════════════════════════════════
│ T │ T1  T2  …  T8
```

- Lọc "Tất cả": mọi khu, theo thứ tự khu, bàn đứng đúng cột / hàng trong Sắp xếp bàn; ô trống giữa hai bàn giữ chỗ.
- Mỗi hàng là một làn, có vạch kẻ ngang giữa các làn của cùng khu; giữa hai khu vạch đậm hơn. Hàng không có bàn nào thì bỏ.
- **[Đề xuất]** Tên khu là nhãn dọc hẹp bên trái (tiết kiệm chiều cao). **Đổi so với 2026-11-17:** dải tên khu trên từng ô thành thừa → dùng
  dải đó cho **tên khách** và biểu tượng ghi chú. Bàn trống: dải để trống.
- Lọc trạng thái khác "Tất cả" hoặc đang tìm bàn: xếp liền như hiện nay (có dải tên khu lại), vì chỉ còn vài bàn.
- Màn đích 1920×1080 có cột phải: 36 bàn của Yên Garden SAU KHI xếp lại thành 6 hàng phải thấy hết, không cuộn (ô được thấp hơn 120px nếu
  chữ không bị cắt). Cách xếp hiện tại (7 hàng) được phép cuộn dọc. Ô co theo số cột lớn nhất, không hẹp hơn
  104px; không đủ chỗ thì bàn xuống dòng trong cùng làn (cuộn dọc), không cuộn ngang. Điện thoại: xuống dòng trong làn.
- Chọn bàn cho đặt bàn, gộp bill, ghép bàn trống: giữ nguyên hành vi. Bảo Lương cũng đổi theo, phải kiểm lại.
- **Dữ liệu bàn của quán:** xếp S thành 3 làn và VIP thành một hàng là sửa dữ liệu prod → hỏi anh Tú ngay trước khi làm, hoặc quán tự kéo.

### 4.9 Báo cáo bàn đã bỏ (gạch 9) [Quán]

Tab mới "Bàn đã bỏ" cạnh "Món huỷ", cùng quyền xem với "Món huỷ".

```
22 bàn đã bỏ · 4.350.000đ
19:42 25/12  S23  Anh Hùng   6 món   420.000đ   Thu ngân   ⌄
     Lượt #01 · 18:05 · Lan    Bia hơi x5 75.000đ · Gà nướng x1 …
```

- Gồm phiên `close_reason = 'staff_reset'` có ít nhất một món. Bàn mở nhầm chưa gọi gì không hiện.
- Kỳ tính theo ngày kinh doanh của **giờ bỏ bàn** (`business_date_of`).
- Món lấy từ mọi đơn CHƯA thu tiền của phiên (kể cả đơn bếp đang làm), trừ lượt đã bị từ chối trước đó (`rejected_at`). Đơn đã thu tiền
  không tính. Món thu ngân đã bỏ riêng hiện gạch, không cộng tiền.
- Tổng tiền = tổng `total_amount` các đơn đó. Đây là tiền KHÔNG thu, không cộng vào doanh thu ở bất kỳ đâu.
- RPC mới `report_abandoned_tables(p_store_id, p_from, p_to)`, theo mẫu `report_voids` nhưng tên người theo luật 4.7 (không rơi về email). Có so sánh kỳ trước và xuất Excel như tab khác.
- Xem lại được bàn đã bỏ trước khi có tính năng (tên khách lấy từ đặt bàn nếu có).

### 4.10 Trang chỉnh mẫu bill (gạch 10) [Quán: hoá đơn đưa khách; cỡ chữ, thứ tự dòng, bố cục]

Cài đặt → In ấn → "Mẫu hoá đơn". Trái: danh sách khối. Phải: xem trước đúng khổ 80mm với bill mẫu, đổi là thấy ngay.

| Khối | Ẩn được | Chỉnh |
|---|---|---|
| Tên quán, Địa chỉ, Số điện thoại, Chữ "HOÁ ĐƠN", Giờ in | Có, trừ Tên quán | thứ tự, cỡ, đậm, căn trái / giữa / phải |
| Bàn (kèm giờ vào, thời gian ngồi) | Chỉ phần giờ | cỡ, đậm |
| Danh sách món (kèm món bỏ / tặng, điều chỉnh số lượng) | Không | cỡ chữ |
| Tổng số món, tổng tiền, giảm giá, tiền đã trả | Không | cỡ chữ |
| QR chuyển khoản | Có | thứ tự |
| Lời cuối bill | Có | nội dung (≤ 120 ký tự), cỡ, đậm, căn |
| Dòng giới thiệu MEVO | Không | — |

- **[Đề xuất]** Thứ tự cố định: Bàn → Món → Tổng tiền đi liền nhau. Các khối khác xếp ở trên hoặc dưới cụm đó tuỳ ý. Tránh bill tổng nằm
  trên món hoặc thiếu số tiền.
- Cỡ chữ 4 nấc: Nhỏ / Vừa / Lớn / Rất lớn. Đổi thứ tự bằng kéo và bằng nút lên / xuống (màn cảm ứng).
- Nút: Lưu, In thử, Về mẫu gốc. Rời trang khi chưa lưu thì hỏi.
- Bảng mới `store_bill_templates` (một dòng mỗi quán, `layout jsonb`, người sửa, giờ sửa). Chỉ chủ quán ghi; người in được bill thì đọc được.
- Một hàm thuần đọc mẫu: thiếu khối thì bù, khối lạ thì bỏ, hỏng thì về mẫu gốc. Đọc mẫu lỗi thì vẫn in bằng mẫu gốc.
- Chưa có mẫu = in giống hôm nay (có test chốt), chỉ khác phần lý do ở 4.4. Áp cho mọi đường in hoá đơn, cả hai chế độ in, kể cả in lại.
- Chưa làm mẫu phiếu bếp; dữ liệu đặt tên theo loại phiếu để sau này thêm được.

### 4.11 Tốc độ tải trang [Quán: popup cài đặt, báo cáo, kho… đều chậm]

**Bước 1, đo trước:** trên mevo.vn đã đăng nhập, mỗi trang 5 lần mở lần đầu và 5 lần mở lại: Báo cáo (8 tab), Kho, Hoá đơn, Thu chi, Công nợ,
Thực đơn, Bàn, Nhân viên, Cài đặt. Ghi vào `docs/perf/`. Số gần nhất đang có là 2026-11-16, trước khi đổi vùng máy chủ sang Mumbai.

**Bước 2, sửa theo thứ tự:**
1. Bấm là thấy khung trang (tiêu đề, bộ lọc, khung chờ) ngay; phần số liệu chảy vào sau.
2. Rê chuột / chạm vào mục menu thì tải trước trang đó. Không tải trước hàng loạt lúc mở POS, để không làm nặng DB giờ đông khách.
3. Báo cáo: hiện số của kỳ này trước, phần so sánh kỳ trước vào sau.
4. Ưu đãi: 4 truy vấn nối tiếp → chạy song song những cái không phụ thuộc nhau. Hoá đơn: việc dọn đơn bỏ dở không còn bắt trang chờ. Hộp cài đặt: bỏ truy vấn tên quán riêng.
5. Truy vấn DB chậm nhất (lãi lỗ, tồn kho, hoá đơn): xem kế hoạch chạy, chỉ sửa khi số đo cho thấy đáng.

**Đạt khi [Đề xuất]:** bấm menu thấy khung trong 0,2 giây; số liệu đầy đủ trong 1 giây ở lần mở đầu (trung vị), đo cùng máy cùng mạng với bước 1.
Không đạt thì báo số thật và nguyên nhân còn lại. Số tiền trên báo cáo không được lấy từ bản lưu cũ mà không tự cập nhật.

## 5. Chia đợt

| Đợt | Việc | DB | Chờ |
|---|---|---|---|
| 1. Hoá đơn và thêm món | 4.1, 4.4 (chưa có nút in huỷ), 4.6, 4.7 | vá `list_open_table_sessions`, RPC tên người gọi | — |
| 2. Sơ đồ | 4.2, 4.3, 4.8 | 2 cột mới, `set_session_info`, vá danh sách phiên + nhập mâm | Đợt 1 (cùng file) |
| 3. Xin huỷ món | 4.5 + nút in phiếu huỷ ở 4.4 | bảng yêu cầu, RPC, nới loại phiếu in | Đợt 2 |
| 4. Báo cáo + mẫu bill | 4.9, 4.10 | 1 RPC báo cáo, 1 bảng mẫu | phần Báo cáo của Đợt T |
| T. Tốc độ | 4.11 | tuỳ kết quả đo | anh Tú đăng nhập để đo; chạy song song Đợt 1–3 |

Mỗi đợt: checklist riêng trong `docs/testing/yg-chinh-sua/`, dừng chờ anh Tú báo PASS.

## 6. Ràng buộc

- Quán đang dùng thật: migration phải chạy được với web cũ (chỉ thêm trường / thêm hàm), áp DB trước rồi mới đưa web lên, tránh giờ bán.
- Migration mới bắt đầu từ **156** (147–152 đã áp prod nhưng nằm ở nhánh mất mạng). Vá hàm đang sống bằng `pg_get_functiondef` + `replace`, neo theo
  bản ĐANG CHẠY trên prod, không theo file cũ.
- Làm từ `main`, KHÔNG chờ nhánh mất mạng (chưa test xong). Nhánh đó sửa cùng các file POS nên khi gộp sau này nó phải tự hoà `main` vào
  trước. Tên khách, ghi chú, tên người gọi chưa vào bản dự phòng lúc mất mạng ở đợt này.
- Hàm nội bộ `REVOKE … FROM PUBLIC, anon, authenticated`; RPC cho người dùng chỉ `GRANT` cho `authenticated`.
- 4.5 và 4.10 thêm quyền / RLS mới: duyệt thiết kế này là duyệt đúng các quyền ghi ở đây, không rộng hơn.
- Giữ đúng nhánh trả trước và quán Bảo Lương. Không sửa luồng thu tiền (`collect_table_bill`, `close_table_session_core`).
- Đẩy lên production và sửa vị trí bàn của quán: hỏi anh Tú tại lúc làm.

## 7. Cách kiểm

- Hàm thuần có vitest: gộp dòng, tìm không dấu, xếp làn, đọc mẫu bill, chọn lý do. Mỗi migration có test PGlite; 4.5 chạy thêm `npm run test:race`.
- Tình huống bắt buộc: hai thu ngân cùng duyệt một yêu cầu; duyệt đúng lúc bàn đang thu; bỏ một phần số lượng; in lỗi sau khi đã lưu món.
- từng file `scripts/verify.d/*.sh` qua hết; chụp Sơ đồ ở 1920×1080 và 1366×768; in thử bill gốc so với hôm nay.

## 8. Để người làm tự quyết

Tên file / thành phần, khoảng cách và màu theo hệ giao diện sẵn có, cách kéo thả trong trang mẫu bill, dạng RPC nội bộ, mốc co ô bàn giữa 104 và 156px.
