# Lớp đọc mới, Đợt 1 — các bước lên máy chủ thật

**Trạng thái (30/12/2026): bước 1 và 2 XONG, đã thử bán trên mevo.vn ở Bảo Lương lúc 11:38. Đã gộp Đợt 4 vào nhánh và thử lại trong Docker: đạt. Bước 3 đã duyệt: nhánh đẩy lúc 12:33, Claude tự thử link xem trước trên Bảo Lương lúc 12:58–13:09: đạt. Anh Tú PASS bước 3 và duyệt bước 4 cùng ngày, không chờ Đợt 4 bán thêm một buổi.** Anh đã PASS bản thử Docker ngày 30/12/2026.

Yên Garden đang bán thật, nên cách đi là: mỗi bước một câu duyệt riêng, chỉ làm lúc quán đóng cửa, bước sau chỉ mở khi bước trước đã kiểm xong.

| Bước | Việc | Khi nào | Yên Garden thấy gì |
|---|---|---|---|
| 1 | Sao lưu toàn bộ dữ liệu, mở thử bản sao | Quán đóng, ngay trước bước 2 | Không gì cả |
| 2 | Cập nhật cơ sở dữ liệu (migration 170, 171) | Ngay sau bước 1 | Không gì cả, vẫn dùng web cũ |
| 3 | Mở link xem trước, anh test trên Bảo Lương | Hôm sau, ban ngày | Không gì cả, vẫn dùng web cũ |
| 4 | Đưa web mới lên mevo.vn | Quán đóng, sau khi anh PASS bước 3 | Hôm sau dùng bản mới |
| 5 | Theo dõi buổi tối đầu tiên | Buổi bán kế tiếp | |

Giữa bước 2 và bước 4, Yên Garden bán ít nhất một buổi bằng web chưa có lớp đọc mới, trên cơ sở dữ liệu mới. Từ 11:54 ngày 30/12, web đó là bản Đợt 4 (`e6541d8`, anh duyệt ở phiên Đợt 4). Nếu phần cơ sở dữ liệu có vấn đề thì lộ ra lúc web chưa đổi, dễ biết lỗi do đâu.

## Bước 1 — Sao lưu
1. Anh nhắn "quán đóng". Không làm nếu quán còn bán.
2. Chép mọi bảng về `D:\Code\mevo-sao-luu\<ngày giờ>-truoc-mig-170`, đếm số dòng từng bảng so với máy thật, như hai lần sao lưu ngày 29/12.
3. Nạp bản sao vào một máy Docker, đếm lại số dòng.
4. Chép riêng thân hàm `list_open_table_sessions` đang chạy.
5. Chạy `supabase/quay-lui/170-171-kiem.sql` (chỉ đọc). Phải ra `0 | 0 | f | f | f | t | t`, không có giao dịch treo, và còn trống ít nhất 1 khe sao chép.

**Dừng nếu:** số dòng lệch, bản sao không mở được, hoặc dòng kiểm khác ở trên.

Bước này cần khoá của máy thật. Phiên này không có khoá; phiên Yên Garden đã làm hai lần sao lưu trước nên sẽ nhờ phiên đó.

## Bước 2 — Cập nhật cơ sở dữ liệu
1. Áp nguyên văn `170_store_changes.sql`, rồi `171_read_open_sessions.sql`, lấy từ git, không chép tay.
2. Chạy lại tệp kiểm. Phải ra `21 | 1 | t | t | t | t | t`.
3. Trên **Bảo Lương**, bằng web đang chạy: mở một bàn, gọi món, duyệt, thu tiền. Xem nhật ký máy chủ không có cảnh báo `mark_store_change` hay `store_change_trigger`.

- Cả hai chỉ thêm phần mới. Không sửa, không xoá dòng đơn, bill, tiền nào.
- 170 phải khoá 21 bảng trong chốc lát. Chờ khoá quá 3 giây thì nó tự bỏ, không đổi gì, chạy lại sau.
- **Dừng và gỡ nếu:** dòng kiểm sai, hoặc gọi món / thu tiền trên Bảo Lương lỗi.

### Kết quả bước 1 và 2 (30/12/2026)
- Sao lưu `D:\Code\mevo-sao-luu\2026-12-30-1124-truoc-mig-170`: 62 bảng, 12.225 dòng, không lệch. Nạp vào Docker đủ dòng (bảng `offline_journal_events` rỗng, không có ở nhánh này).
- Trước khi áp trên máy thật đã áp thử trên đúng bản sao đó: 61 bảng không đổi dòng nào, bill cả 4 quán giống từng chữ.
- Áp 170, 171 lúc 11:26. Dòng kiểm `21|1|t|t|t|t|t`; hàm, quyền, trigger, luật nghe giống bản Docker từng dấu vân tay.
- 10 phiên còn nợ của Yên Garden: bill giống từng chữ trước và sau. 2.457 đơn, 341 lần thu, tổng tiền không đổi.
- Bán thử trên Bảo Lương bằng chính các lệnh web gọi (gọi món, đọc bill, duyệt, thu 160.000đ, báo thay đổi) trong một giao dịch rồi huỷ: đạt, không để lại đơn nào.
- Nhật ký tới 11:28: không lỗi. Hai cảnh báo "transaction in progress" là do tệp 170 tự mở giao dịch trong công cụ áp, vô hại.
- Bấm thử trên mevo.vn (web cũ `cb51ca9`), Bảo Lương Bàn 1, 11:38: gọi món từ màn nhân viên → hiện ở POS sau 0,9 giây → duyệt (2 phiếu in xong) → thu tiền mặt 89.000đ → bàn về Trống ở cả hai màn. Để lại một hoá đơn thử 89.000đ ở Bảo Lương.
- Phiên Đợt 4 báo 6 bộ e2e trên Bảo Lương sau khi áp: 80 bài đạt, 0 hỏng, 1 bỏ qua như trước.
- Nhật ký 11:28–11:40, khoảng 8.700 lượt gọi: một lượt 400 là câu từ chối đúng nghiệp vụ ("Bàn đã đóng"); một lượt 502 lúc 11:37:00 do cổng mạng Supabase (Hồng Kông) trả sau 4ms, chưa tới cơ sở dữ liệu. `list_open_table_sessions`: 877/878 lượt tốt, trung bình 114ms. Gặp lại 502 nhiều lần thì phải xem tiếp.

## Bước 3 — Anh test link xem trước trên Bảo Lương
**Anh Tú chọn ngày 30/12: làm SAU khi Đợt 4 đã lên mevo.vn.** Trước khi mở link: gộp `main` (đã có Đợt 4) vào nhánh này, chạy đủ bộ kiểm và thử lại trong Docker, chú ý màn Bàn của nhân viên (`tables-client.tsx`, hai nhánh cùng sửa). Đẩy nhánh lên vẫn hỏi anh.

**Đã gộp và thử lại (30/12, 12:00–12:12, chỉ ở máy, commit `f882a10`):**
- Xung đột chỉ ở `CLAUDE.md`, `TESTING.md`, `docs/decisions.md`. Bỏ `lib/coalesce-load.ts` vì không còn màn nào dùng.
- 2.502 test admin-web, 772 test cơ sở dữ liệu, 76 test đua, 274 test Mini App, 103 test phần mềm in, 13 bài độ đúng: xanh. Lượt đầu chạy cả sáu bộ một lúc thì hết bộ nhớ (9 tệp SQL sập, 2 bài web quá 5 giây); chạy lại ít luồng hơn thì xanh hết.
- Trình duyệt với máy thử có đủ mig 168–171: xin huỷ món 0,26 giây, duyệt huỷ 0,25 giây, gọi món 0,22 giây, bỏ bàn 0,21 giây, thu tiền 0,44 giây; số tiền đúng. Báo cáo "Bàn đã bỏ" đúng. Sửa mẫu hoá đơn trong hộp Cài đặt, đơn gửi lúc hộp đang mở vẫn hiện ở POS. Tắt tín hiệu: đơn hiện sau 1,4 giây, bật lại tự nối sau khoảng 7 giây.
- Thấy thêm, có sẵn trên mevo.vn, chưa sửa: mở POS trên màn hẹp, câu báo lỗi bị tấm bill che (ví dụ bỏ bàn khi còn lượt chờ duyệt). Máy POS màn rộng thấy bình thường.

1. Đẩy nhánh `feat/lop-doc-moi` lên GitHub, Vercel tạo link riêng. mevo.vn chưa đổi.
2. Link này nối **dữ liệu thật**, nên chỉ đăng nhập Bảo Lương, không mở Yên Garden.
3. Anh làm lại Test 1, 2, 3 trong [DOT-1.md](DOT-1.md) trên link đó, bằng điện thoại thật và máy in thật.

**Anh Tú PASS 30/12/2026.** Bỏ phần thử máy in: bản này không sửa phần gửi phiếu ra máy in.

### Kết quả Claude tự thử (30/12, 12:58–13:09, dữ liệu thật của Bảo Lương)
Thời gian tính từ lúc bấm tới lúc màn kia đổi:

| Việc | Thời gian | Kết quả |
|---|---|---|
| Nhân viên gọi món → POS (3 lần) | 1,5 / 0,86 / 0,72 giây | Đúng món, đúng tiền |
| POS duyệt → màn nhân viên | 0,79 giây | "Chờ xử lý" thành "Đã nhận" |
| Xin huỷ 1 trong 2 phần → POS | 0,72 giây | Đúng món, đúng bàn |
| POS duyệt huỷ → màn nhân viên | 0,67 giây | 328.000đ còn 239.000đ |
| Chuyển V5 sang V4 | dưới 1 giây | Đúng bàn ở cả hai màn |
| Thu tiền mặt 239.000đ | 0,79 giây | Bàn trống, đơn đã thu, phiên đóng |
| Bỏ bàn V5 (150.000đ) | 0,68 giây | Đơn huỷ, bàn trống |

- Đặt bàn, Hoá đơn, Thu chi, Báo cáo, Cài đặt mở được, quay lại POS vẫn "Trực tuyến". Hoá đơn và Báo cáo cùng ghi 741.000đ của ngày.
- Nhật ký 12:56–13:09, khoảng 3.700 lượt gọi: không lượt nào lỗi, không cảnh báo báo đổi.
- Yên Garden: 1.239 đơn, 444.814.500đ, 0 báo đổi, 10 phiên còn nợ vẫn nguyên.
- Để lại ở Bảo Lương: hoá đơn thử V4 239.000đ, hai đơn đã huỷ (Bàn 1 do người khác đang thử từ chối, V5 do Claude bỏ bàn). Không đụng Bàn 4, Bàn 12.
- **Chưa thử được: in qua phần mềm in.** Lúc 13:01:52 có người đổi Bảo Lương sang in bằng trình duyệt, nên hai lần "Duyệt & in bếp" không tạo phiếu cho phần mềm in. Phải bật lại ở Cài đặt → In ấn trước khi anh thử máy in.
- Lần đầu mở, màn Bàn mất 16 giây mới nối. Mở lại 5 lần thì nối sau 0,6–4 giây. Lúc đó tab nằm nền; POS mở ở tab nền cũng đứng ở "Đang tải trang" trên cả mevo.vn, nên nhiều khả năng do trình duyệt hãm tab ẩn. Khi thử điện thoại nhớ để ý.
- Bảng lỗi trình duyệt của tab POS có 2 dòng React #418 (chữ máy chủ dựng khác chữ trình duyệt dựng). Mở mới từng trang thì không lặp lại, chưa rõ nguyên nhân, không thấy ảnh hưởng.

## Bước 4 — Web mới lên mevo.vn
1. Anh nhắn "quán đóng". Gộp nhánh vào `main`, đẩy lên, chờ Vercel và GitHub xanh.
2. Kiểm `mevo.vn` đã trỏ đúng commit mới, mở từng trang POS và màn nhân viên trên Bảo Lương.
3. **Trước giờ bán, quán tải lại trang ở máy POS và mọi điện thoại nhân viên.** Máy nào quên thì vẫn chạy bản cũ, không hỏng, chỉ chưa nhẹ hơn.

Đợt 4 (bàn đã bỏ, mẫu hoá đơn) lên trước ngày 30/12 lúc 11:54. Để Đợt 4 bán xong ít nhất một buổi rồi mới làm bước này: hai thay đổi một buổi thì khó biết lỗi do bên nào.

## Bước 5 — Buổi tối đầu tiên
Theo dõi bằng nhật ký và số đo của Supabase, không chạy lệnh nặng lúc quán bán.

**Đưa web cũ lên lại ngay nếu** có một trong các dấu hiệu:
- món nhân viên gọi không hiện ở POS sau 10 giây;
- số tiền ở POS và điện thoại lệch nhau;
- POS báo "mất kết nối" lặp đi lặp lại dù mạng quán vẫn tốt.

## Quay lui
| Tình huống | Cách làm | Mất gì |
|---|---|---|
| Web mới có lỗi | Trỏ mevo.vn về bản trước trên Vercel (hiện là Đợt 4, `dpl_GLXnvKFtFUjuCsEXzcGKYEjyVsDc`), quán tải lại trang. Cơ sở dữ liệu để yên | Không mất đơn, không mất tiền |
| Cơ sở dữ liệu có vấn đề | Chạy `supabase/quay-lui/170-171.sql`, lúc quán đóng | Không mất đơn, không mất tiền |

Bản sao lưu ở bước 1 là lưới cuối, hai cách trên không cần tới nó.

## Chi phí
Dự kiến không tăng phí. Gói Pro gồm 5 triệu tin báo mỗi tháng, vượt thì 2,5 USD cho mỗi triệu; mỗi thiết bị nhận một tin tính một lần.
Ước rộng tay: 2.000 thay đổi mỗi buổi × 8 thiết bị × 30 ngày ≈ 0,5 triệu, bằng khoảng 1/10 mức có sẵn. Đây là ước tính, xem lại số thật sau tuần đầu.
Nguồn: [Realtime Pricing](https://supabase.com/docs/guides/realtime/pricing), [Manage Realtime Messages usage](https://supabase.com/docs/guides/platform/manage-your-usage/realtime-messages).

## Đã diễn tập trong Docker (30/12/2026)
Máy thử cỡ Micro, có đúng các migration máy thật đang có (tới 169), dữ liệu giả. Chạy lại: `bash scripts/thu-tai/dien-tap-len-that.sh` (khoảng 1 phút).
- Áp 170 và 171 trong lúc 4 người gửi 600 đơn: mỗi tệp dưới 1 giây, 600 đơn vào đủ, 0 lỗi.
- Gỡ ra: hàm đọc bill cũ trở lại giống từng chữ, vẫn gọi món được. Áp lại được.
- Web đang chạy trên mevo.vn (`cb51ca9`) nối vào cơ sở dữ liệu đã có 170–171: POS báo "Trực tuyến", ba đơn hiện sau 0,2–0,7 giây, duyệt và thu tiền mặt đúng.

**Chưa diễn tập được:** nạp đủ dữ liệu thật của quán, tốc độ mạng Việt Nam ↔ máy chủ, và máy in thật. Bước 2 và 3 kiểm những phần đó trên Bảo Lương.
