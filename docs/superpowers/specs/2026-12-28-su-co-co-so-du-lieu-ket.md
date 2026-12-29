# Sự cố cơ sở dữ liệu kẹt tối 28/12/2026 — hồ sơ để sửa dứt điểm

**Lệnh của anh Tú (tối 28/12):** không đụng gì khi quán đang bán; ghi lại, sáng hôm sau sửa dứt điểm.
Anh nghi do mã chứ chưa chắc do gói máy chủ. Hai khả năng dưới đây đều phải kiểm, chưa kết luận.

## Diễn biến (giờ Việt Nam)
- Đợt nhỏ: 19:04, 19:15, 19:20, 19:30, 19:40 (mỗi đợt khoảng 1 phút, tự hết).
- 19:51 kẹt nặng, 12 bàn đang mở. 19:52–20:03 phần lớn lượt hỏi quá 0,8 giây, lâu nhất 104 giây, có lỗi 500/504.
- 20:03–20:05 bớt lỗi nhưng CHƯA hồi: 46–73% số lượt còn chậm, lâu nhất 15–38 giây mỗi phút. Kẹt tới tận lúc đổi cỡ máy chủ.
- 20:06–20:08 anh Tú nâng gói Pro và đổi máy chủ Nano → **Micro (1GB)**: mất kết nối khoảng 2 phút, lên lại 20:08:42.
- 20:09 bình thường: 373 lượt, 1 lượt quá 0,8 giây, không lỗi, thời gian giữa 91ms. RAM còn trống 537MB, mượn đĩa 116MB (trước ~480MB),
  40 giây đo không chờ đĩa giây nào. Mới theo dõi 1 phút, cần xem lại cả buổi tối đông.
- Đơn Yên Garden còn đủ trong hệ thống: 12 bàn mở, 132 đơn trong ngày, không đơn nào trống món.
- Trang Supabase lúc đó: PostgREST và Auth "Unhealthy", Database "Healthy", CPU 19%, RAM 74%, 24/60 kết nối, **No backups**.

## Lỗi đỏ gồm những gì (nhật ký Postgres 18:00–20:04, 135 dòng)
| Lỗi | Số dòng | Nhận định |
|---|---|---|
| `invalid column for filter store_id` | 90 | **Lỗi ở mã / quyền**, có đều cả lúc máy chạy êm. Kênh nghe trực tiếp (Realtime) đăng ký bị từ chối |
| `canceling statement due to statement timeout` | 35 | Hậu quả của việc kẹt |
| `permission denied for function …` | 5 | Lúc 19:52–19:55, lượt hỏi đi với vai khách vãng lai; có thể do gia hạn phiên đăng nhập hỏng vì kẹt |
| Mất kết nối, huỷ lệnh | 4 | Hậu quả |
| "Còn 1 đơn chưa được chủ quán xác nhận" | 2 | Luật nghiệp vụ, bình thường |

PostgREST có hơn 320 dòng "Thread killed by timeout manager", có cả trước lúc kẹt.

## Hai khả năng
**A. Mã hỏi quá dày.** 19:30–19:50 có khoảng 600 lượt mỗi phút cho hai quán. Khoảng một nửa đến từ thanh "Gọi nhân viên" ở `/staff`
(2 giây một lần, 3 lượt mỗi lần). Đã sửa ở `c670220`, lên mevo.vn sáng 2026-12-29 (main `8f3028f`). POS cũng hỏi 2 giây một lần cho chuông gọi và đặt bàn.
Kênh nghe trực tiếp bị từ chối 90 lần thì các màn đó chỉ còn sống nhờ hỏi định kỳ.
Giả thuyết cho lỗi `store_id`: kênh đăng ký khi chưa gắn (hoặc đã mất) phiên đăng nhập, nên chạy với vai `anon`; các bảng
`table_sessions` (mig 039), `service_requests` (050), `table_areas` (048) đã gỡ quyền của `anon` nên Realtime coi như không có cột. CHƯA kiểm chứng.

**B. Máy chủ thiếu bộ nhớ.** 407MB RAM, mượn ~0,5GB đĩa; 17:03 đo được một phút đứng chờ đĩa 22 giây, CPU gần như rảnh.
Chưa đo được đúng lúc kẹt. A và B có thể cộng dồn: hỏi dày làm máy thiếu bộ nhớ sớm hơn.

Lưu ý: lúc 19:51–19:52 phiên này có vài lượt đọc chỉ số và một câu hỏi SQL nhẹ, chưa loại trừ góp phần.

## Việc sáng mai, theo thứ tự
1. Xác nhận quán chưa bán, không còn bàn mở.
2. **Sao lưu toàn bộ cơ sở dữ liệu về máy anh Tú trước khi đụng bất cứ thứ gì** (gói Pro có sao lưu hằng ngày nhưng chưa chắc đã có bản đầu tiên). Mở thử bản sao xem đủ dòng.
3. Đối chiếu đơn và bill Yên Garden từ 19:51 tới lúc hết kẹt với quán: đơn trùng, đơn thiếu, bill thu dở. Nghi trùng: S21 "1x Trà Đá" lúc 19:49 (POS) và 19:59 (nhân viên).
4. Tìm đúng kênh gây lỗi `store_id` (thử trên Bảo Lương: đăng ký khi chưa có phiên / có phiên), viết bài thử, sửa.
5. Rà mọi chỗ hỏi định kỳ của POS và `/staff`; khi kênh trực tiếp chạy tốt thì giãn nhịp dự phòng.
6. So số lượt hỏi và số đợt kẹt trước / sau bản 28/12 (`1124ad0`) xem bản mới có làm nặng thêm không.
7. Đo lại bộ nhớ và đĩa sau khi sửa, lúc quán đông. Micro vẫn mượn đĩa nhiều thì mới trình anh lên Small, kèm số trước / sau.
8. Bộ thử trình duyệt trên Bảo Lương, anh test, rồi hỏi anh mới đưa phần sửa mới lên mevo.vn. (Bản tốc độ + thanh gọi nhân viên đã lên 2026-12-29.)
