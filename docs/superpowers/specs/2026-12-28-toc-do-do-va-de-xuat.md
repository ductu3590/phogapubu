# Tốc độ cài đặt / báo cáo / kho: kết quả đo và đề xuất (Đợt T)

Đo 2026-12-28 16:00–16:15 trên mevo.vn (bản 1124ad0), chủ quán Bảo Lương, từ máy anh Tú. **Chờ anh duyệt, chưa sửa mã.**

## Từ lúc bấm đến lúc đủ nội dung (mở lần đầu)
| Trang | Thời gian |
|---|---|
| Cài đặt | 0,9–1,9 giây, một lần 3,2 giây (8 lần) |
| Kho | 1,25 giây (1 lần) |
| Báo cáo | 1,2 giây (1 lần) |
| Hoá đơn | 1,1–2,1 giây (7 lần) |
| Công nợ | 1,26 giây (1 lần) |

## Nguyên nhân
1. **Proxy hỏi thừa hai câu mỗi lần chuyển trang (~170ms).** `proxy.ts` định cho lượt chuyển trang đi nhanh bằng
   `request.headers.get('rsc') === '1'`, nhưng Next 16 xoá header này trước khi gọi proxy
   (`next/dist/server/web/adapter.js:142`, tài liệu proxy mục "RSC requests"). Nhánh đó không chạy với lượt chuyển trang,
   nên proxy vẫn gọi `getUser` rồi `mevo_operators` nối tiếp. Nhật ký Supabase 08:50–09:13 UTC: 882 + 877 lượt từ `SIN`,
   trung vị 86ms + 84ms. Trang phía sau (`loadOperator`) tự kiểm lại cả hai.
2. **Proxy chạy ở Singapore, trang ở Mumbai (~100ms).** `vercel.json` `regions: bom1` không dời proxy.
   Byte đầu, trung vị 14 lần: không qua proxy 208ms · qua proxy không làm gì 310ms · qua proxy như hiện nay 480ms.
3. **Mở lần đầu mới đi lấy dữ liệu.** Khung chờ được tải sẵn (hiện sau ~36ms), nội dung thì không.
4. **Cơ sở dữ liệu thỉnh thoảng khựng cả cụm.** Tối 27/12, 19–21 giờ: 14 trên 60 phút mỗi giờ có lượt quá 0,8 giây, lâu
   nhất 27 giây (khoảng 1,3% số lượt). CHƯA rõ nguyên nhân.

Đã loại trừ: khoảng cách trang ↔ cơ sở dữ liệu (cùng Mumbai, 10–40ms mỗi câu); hàm báo cáo hoá đơn (Yên Garden 7–29ms);
các lượt tải sẵn khung chen chỗ (bỏ hẳn cũng không nhanh hơn rõ).

## Đề xuất
| Bước | Việc | Lợi (ước từ số đo) | Rủi ro |
|---|---|---|---|
| 1 | Nhận lượt chuyển trang bằng `sec-fetch-dest` (khác `document`); thiếu header thì kiểm đầy đủ như cũ | ~170ms mỗi lần bấm, mọi trang | Thấp. Chạm cổng đăng nhập; layout + RLS vẫn kiểm |
| 2 | Tải sẵn cả nội dung khi rê chuột / vừa chạm vào nút | Bớt khoảng thời gian từ lúc rê đến lúc bấm | Thấp. Thêm lượt đọc |
| 3 | Hoá đơn: việc quét đơn bỏ dở chạy song song, bớt câu hỏi người dùng lặp | ~35ms | Thấp |
| 4 | Tìm nguyên nhân cơ sở dữ liệu khựng | Hết các lần chờ vài giây | Chỉ đọc; cách sửa trình riêng |
| Để sau | Cho lượt chuyển trang bỏ qua hẳn proxy | thêm ~100ms | Vừa: proxy đang lo gia hạn phiên, làm sai có thể bị đăng xuất |

Kiểm sau khi sửa: đo lại cùng cách; test proxy cho lượt chuyển trang, tải cứng, chưa đăng nhập, sai vai, còn cờ đổi mật khẩu.

## Kết quả bước 4 (2026-12-28, tối)
- Máy chủ cơ sở dữ liệu gói Free (Nano): 407MB RAM, mượn khoảng 0,5GB đĩa. Đo 17:03–17:05: phút đầu đứng chờ đĩa 22 giây, đọc lại 219MB
  từ vùng mượn; phút sau 5,6 giây. CPU gần như rảnh. Đây là một trong hai khả năng, chưa kết luận: xem `2026-12-28-su-co-co-so-du-lieu-ket.md`.
- 19:51 kẹt nặng: 48–90% số lượt quá 0,8 giây mỗi phút, có lượt 91 giây, có lỗi 500/504.
- Tối 28/12 anh Tú đã nâng Pro + Micro 1GB, chạy lại bình thường. Đã giảm lượt hỏi của màn nhân viên, chưa lên mevo.vn.
