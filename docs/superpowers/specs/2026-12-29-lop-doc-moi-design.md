# Lớp đọc mới cho POS và màn nhân viên — thiết kế

**Trạng thái:** anh Tú duyệt làm Đợt 1 ngày 29/12/2026, chỉ trong Docker. Mã xong ở nhánh `feat/lop-doc-moi`, chưa đụng máy chủ thật; mỗi bước lên production phải hỏi anh. Chi tiết đã đổi so với bản này nằm ở kế hoạch `docs/superpowers/plans/2026-12-29-lop-doc-moi-dot-1.md`.
**Bản mẫu đã thử tải:** `scripts/thu-tai/lop-doc-moi.sql` (cố ý không nằm trong `supabase/migrations`).
**Hồ sơ sự cố dẫn tới việc này:** `2026-12-28-su-co-co-so-du-lieu-ket.md`.

## 1. Vấn đề

Tối 28/12, 19:30–19:50, cơ sở dữ liệu nhận khoảng 600 lượt gọi mỗi phút, trong khi cả ngày Yên Garden chỉ có khoảng 130 đơn.
Gần như toàn bộ là các màn hình hỏi đi hỏi lại "có gì mới không?":

| Nguồn | Vì sao tốn |
|---|---|
| Thanh gọi nhân viên (bản tối 28/12) | 2 giây một lần, mỗi lần 3 lượt gọi. Bản sáng 29/12 đã giảm còn 5 giây, 1 lượt |
| Một máy POS | khoảng 115 lượt/phút lúc không ai bấm; 5 giây tải lại toàn bộ bill của mọi bàn |
| Kênh `postgres_changes` | Realtime đọc nhật ký ghi của Postgres liên tục và kiểm quyền từng dòng cho từng người nghe: 54% thời gian xử lý của cơ sở dữ liệu |
| Mỗi thay đổi | mọi máy tải lại mọi bàn, dù chỉ một bàn đổi |

## 2. Ý chính

1. **Cơ sở dữ liệu tự báo.** Giao dịch nào đổi dữ liệu của quán thì ghi một dòng "vừa đổi cái gì" và bắn **một** tín hiệu ngắn vào kênh riêng của quán.
2. **Màn hình chỉ tải lại phần vừa đổi**, thường là một bàn.
3. **Lưới an toàn là một câu hỏi rẻ:** 15 giây một lần hỏi "từ lần trước tới giờ có gì đổi?". Mất tín hiệu thì hỏi 3 giây một lần.

Phần tiền, đơn, bill, kho, in phiếu giữ nguyên. Thiết kế này chỉ thay cách ĐỌC.

## 3. Phía cơ sở dữ liệu

| Thành phần | Việc |
|---|---|
| Bảng `store_changes` | Mỗi dòng: quán, loại (`phien`, `goi`, `dat_ban`, `dat_mon`, `ca`, `in`, `thuc_don`, `so_do`), id phiên nếu có. Không ai đọc thẳng được, chỉ qua RPC |
| `mark_store_change` | Ghi dòng + `realtime.send` vào kênh riêng `quan:<store_id>`. Một giao dịch đổi 5 món của một bàn chỉ báo một lần |
| Trigger `zz_bao_doi` | Gắn vào 15 bảng mà POS và màn nhân viên hiển thị |
| `pos_changes_since(quán, con trỏ)` | Trả các dòng đổi từ con trỏ trước. Dọn luôn phiên hết hạn (việc `list_open_table_sessions` đang làm trong mỗi lượt đọc) |
| `read_open_sessions(quán, các phiên)` | Cùng thân hàm với `list_open_table_sessions`, thêm bộ lọc theo phiên |
| Luật quyền trên `realtime.messages` | Chỉ người của đúng quán (`is_store_scoped_operator`) nghe được kênh của quán đó |

Ba điểm phải giữ:

- **Không dùng một dòng đếm số chung cho mỗi quán.** Hai đơn cùng lúc sẽ phải chờ nhau, có thể khoá chéo với RPC thu tiền. `store_changes` chỉ thêm dòng, khoá chính có mã giao dịch nên không ai chờ ai.
- **Con trỏ là mốc giao dịch (`pg_snapshot_xmin`), không phải số thứ tự.** Đơn ghi trước mà chốt sau vẫn không bị lọt. Đổi lại đôi khi nhận lại dòng đã biết, màn hình bỏ qua theo id.
- **Lỗi khi báo không được làm hỏng đơn.** Trigger nuốt lỗi và ghi cảnh báo; màn hình vẫn có lưới 5 phút.

Khi lên thật, `list_open_table_sessions` đổi thành vỏ gọi `read_open_sessions` để chỉ còn MỘT thân hàm. Bản mẫu sinh thân hàm bằng `pg_get_functiondef` nên hai bản đang giống nhau từng chữ.

## 4. Phía màn hình

Một bộ theo dõi duy nhất cho mỗi tab, thay `realtime-watch.ts` và các nhịp hỏi rời:

| Tình huống | Hành động |
|---|---|
| Mở màn, hoặc con trỏ cũ quá 1 giờ | Lấy con trỏ TRƯỚC, rồi tải đầy đủ |
| Có tín hiệu | Gom 100ms, tải đúng các phiên trong tín hiệu; loại khác thì tải đúng loại đó |
| Kênh đang nối | Hỏi `pos_changes_since` 15 giây một lần |
| Kênh mất | Hỏi 3 giây một lần, nối lại thì hỏi ngay |
| Đọc hỏng | Không đánh dấu "đã biết", lượt sau tải lại |
| Việc đổi theo GIỜ (đặt bàn sắp tới, gọi nhắc khách, máy in mất kết nối) | 60 giây một lần |
| Lưới cuối | 5 phút tải đầy đủ một lần |

**Phải gắn phiên đăng nhập (`await realtime.setAuth()`) xong mới mở kênh.** Xem mục 6.

## 5. Nơi phải đổi

`postgres_changes` chỉ hết tốn khi KHÔNG còn ai nghe, vì chỉ một người nghe là Realtime lại đọc nhật ký liên tục. Hiện còn các nơi:

| Nơi | Đợt |
|---|---|
| POS (`cashier-session-watcher`, `reservation-queue-watcher`, `service-request-queue`, `use-floor-layout`), trang Hoá đơn, trang Đặt bàn | 1 |
| Màn nhân viên (`staff/order`, `staff/tables`, `staff/orders`, thanh gọi nhân viên) | 1 |
| Màn bếp (quán trả trước) | 2 |
| Mini App (`order-status`, `session-orders`): khách không đăng nhập nên cần kênh theo mã đơn, không dùng kênh của quán | 2 |
| Phần mềm in: giữ nhịp 2 giây; muốn giảm phải cài lại ở quán | để sau |

Thứ tự lên thật: sao lưu → áp migration (chỉ thêm, mã cũ vẫn chạy bình thường) → đưa màn hình mới lên Bảo Lương → anh test → Yên Garden.
Quay lui: đưa bản web cũ lên lại; phần cơ sở dữ liệu nằm yên không ảnh hưởng.

Bảng mới nào hiện lên bill POS (ví dụ bảng xin huỷ món của Đợt 3) cũng phải gắn trigger `zz_bao_doi`, không thì POS chỉ thấy sau tối đa 5 phút.

## 6. Kết quả thử tải (29/12/2026, Docker trên máy anh Tú)

### Cách thử
- **Máy giả lập gói Free:** Postgres 17.6 + PostgREST + Auth nhốt chung một giới hạn: 0,8 nhân chip, đĩa 250 lượt/giây và 5MB/giây (mức nền
  Supabase công bố cho Nano), cấu hình Postgres chép từ máy thật tối 28/12 (bộ đệm 280MB, 60 kết nối). Realtime để ngoài vì trên Supabase nó chạy ở máy riêng.
- **Tối 28/12 thật:** 12 bàn mở cùng lúc, giờ cao nhất 59 đơn, 1 POS, khoảng 3 điện thoại, 1 phần mềm in.
- **Bài thử gấp đôi mọi thứ:** 24 bàn (8–20 lượt gọi mỗi bàn), 120 đơn/giờ, 2 POS, 6 điện thoại, 2 phần mềm in, 2.240 đơn cũ. Sau đó dồn dập 600 đơn/giờ.
- Ba cách đọc chạy song song: **A** = mã tối 28/12, **B** = mã trên mevo.vn sáng 29/12, **C** = lớp đọc mới. Phần ghi đơn và mở trang giống hệt nhau.
- A và B được chạy ở điều kiện tốt nhất (kênh nghe luôn gắn đúng phiên).

### Đủ RAM (300MB cho cơ sở dữ liệu)

| Đông gấp đôi | A | B | C |
|---|---|---|---|
| Lượt gọi mỗi phút | 1.114 | 636 | **272** (60 là phần mềm in, khoảng 110 là mở trang gọi món) |
| Dữ liệu tải mỗi phút | 17,6MB | 17,1MB | **2,4MB** |
| Chip | 22% | 11% | **4%** |
| 95% số lượt nhanh hơn | 201ms | 206ms | **30ms** |
| Đơn hiện lên POS, thường gặp | 0,44s | 0,56s | **0,11s** |
| Lượt lỗi | 0 | 0 | 0 |

Dồn dập 600 đơn/giờ: 1.686 / 1.229 / **458** lượt mỗi phút, không cách nào lỗi.

### RAM hẹp dần (số lượt lỗi: đông gấp đôi / dồn dập)

| RAM cho cơ sở dữ liệu | A | B | C |
|---|---|---|---|
| 300MB | 0 / 0 | 0 / 0 | 0 / 0 |
| 240MB | 0 / 0, có lượt 4,6s | 2 / 0, có lượt 8,5s | 0 / 0, chậm nhất 2,0s |
| 200MB | **kẹt** 154 / 78, hỏng 19 đơn trong 25 | **kẹt** 30 / 108, hỏng 6 đơn trong 25 | 0 / 12, hỏng 4 đơn trong 26 lúc dồn dập |
| 160MB | **kẹt** | **kẹt** | **kẹt** 86 / 92 |
| 160MB nhưng đĩa còn sức chạy nhanh (3.000 lượt/giây) | 0 / 0 | không thử | 0 / 0 |

### Đọc kết quả
1. **Lúc kẹt, máy thử giống máy thật tối 28/12:** chip rảnh (khoảng 15%), đứng chờ đĩa 70–80% thời gian, cùng loại lỗi 500 / 504.
   Vậy thứ trực tiếp làm kẹt nhiều khả năng là **thiếu RAM khi đĩa đã tụt về mức nền**. Cách đọc dày làm máy tới điểm đó sớm hơn.
2. **C chịu được mức RAM mà A và B đã kẹt**, nhưng không cứu được máy thiếu RAM quá nặng.
3. Đĩa còn nhanh thì thiếu RAM vẫn sống. Có thể vì vậy tối 28/12 chạy êm vài giờ rồi mới kẹt. Đây là suy luận, chưa đo được trên máy thật.
4. **Chưa biết tối 28/12 cơ sở dữ liệu thật còn bao nhiêu trong 407MB RAM** (phần còn lại do hệ thống của Supabase dùng), nên không hứa được là gói Free chịu nổi.

### Độ đúng
- 13/13 mục của `scripts/thu-tai/kiem-dung.sh` đạt: bill giống từng chữ bản cũ, đơn chốt trễ không bị lọt, hai đơn cùng lúc không chờ nhau, quán khác không nghe và
  không đọc được, phần báo tin hỏng thì đơn vẫn vào.
- Cuối bài thử ở mức 200MB trở lên, cả 8 màn của C khớp từng chữ với bản tải đầy đủ. Đã cắt tín hiệu 60 giây ở một POS và một điện thoại: đơn hiện chậm nhất khoảng 3 giây khi máy đủ RAM, không sót.
- Màn gọi món của nhân viên ở A và B không khớp vì mã hiện tại không nghe bảng đơn ở màn đó.

### Lỗi tìm được dọc đường: kênh nghe mở trước khi gắn phiên đăng nhập
Tái hiện bằng đúng cách khởi tạo của `createBrowserClient`: kênh vào với vai khách vãng lai, Postgres báo `invalid column for filter store_id` (đúng dòng đã
có 90 lần tối 28/12), màn hình vẫn thấy "đã nối" nhưng **không nhận tin nào** và không tự hồi. `await client.realtime.setAuth()` rồi mới mở kênh thì nhận đủ.
Chưa đo máy thật bị bao nhiêu phần trăm số lần mở. Đã sửa riêng trên nhánh này (`admin-web/lib/realtime-auth.ts`), chờ test theo `docs/testing/yg-chinh-sua/KENH-NGHE.md`.

### Giới hạn của bài thử
- Mỗi mức RAM chỉ chạy một lần, mỗi lần 6,5–13 phút, không phải cả buổi tối.
- Không có đường mạng Việt Nam ↔ máy chủ: số mili giây là thời gian phía máy chủ.
- Chip 0,8 nhân là ước lượng; chưa thử lúc máy Nano hết phần chip chạy nhanh.
- Bộ mô phỏng gọi thẳng các RPC theo nhịp của mã, không mở trình duyệt thật.

### Chạy lại
```
export NM=D:/Code/mevo/admin-web/node_modules
bash scripts/thu-tai/kiem-dung.sh                      # độ đúng, ~40 giây
RAM_MB=200 bash scripts/thu-tai/chay.sh c <thư mục>    # a | b | c, ~13 phút, chạy song song được
python scripts/thu-tai/bang.py <thư mục> a b c
bash scripts/thu-tai/dung-may.sh c xoa                 # xoá máy thử
```

### Đo lại với mã Đợt 1 thật (chiều 29/12, 240MB, mỗi cách một lượt 5,5 phút, hai cách chạy cùng lúc)

| | B, đông gấp đôi | C, đông gấp đôi | B, dồn dập | C, dồn dập |
|---|---|---|---|---|
| Lượt gọi mỗi phút | 638 | **272** | 1.074 | **492** |
| Dữ liệu tải mỗi phút | 18,0MB | **2,2MB** | 34,6MB | **4,6MB** |
| 95% số lượt nhanh hơn | 277ms | **26ms** | 2.088ms | **129ms** |
| Lượt chậm nhất | 0,6s | **0,1s** | 8,7s | **1,1s** |
| Lượt lỗi | 0 | 0 | 3 | **0** |

C chạy trên migration 170–171 thật; phần màn hình vẫn là bộ mô phỏng, đã chỉnh cho khớp `lib/store-changes.ts`. Cuối bài, cả 8 màn của C khớp bản tải đầy đủ.

## 7. Đề xuất
1. Giữ Pro + Micro cho Yên Garden. Không quay về Free chỉ dựa vào bài thử này.
2. Sửa ngay lỗi gắn phiên (nhỏ, độc lập).
3. Làm lớp đọc mới Đợt 1 (POS + màn nhân viên), thử trên Bảo Lương trước.
