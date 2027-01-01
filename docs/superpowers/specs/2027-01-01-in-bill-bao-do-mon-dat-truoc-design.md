# Tự in hoá đơn khi thu, thu gọn báo đỏ, nhân viên xem món đặt trước

Anh Tú duyệt hình 2027-01-01. Quán xin: Yên Garden.

## Vì sao
- Khách trả tiền xong không có hoá đơn nếu thu ngân quên in tạm tính trước.
- Quán đông thì dải đỏ "hết hạn chưa thu" và thẻ đặt bàn chiếm gần hết cột phải của POS.
- Nhân viên chỉ thấy bàn đặt trước sau khi thu ngân bấm "Khách đã đến", không kịp chuẩn bị nước chấm, đồ kèm.

## Làm gì
1. **Thu xong tự in.** Ô "In hoá đơn khi thu" tích sẵn, bỏ tích chỉ cho bill đó. Tiền ghi trước, in chạy nền: máy in hỏng không chặn thu tiền, chỉ báo và chỉ chỗ in lại. Lần thu báo "đã thu từ trước" vẫn in, vì lần đầu có thể mất mạng trước khi kịp in. Bill đã thu có khung ĐÃ THANH TOÁN; có phần nợ thì GHI NỢ số tiền. Khung không thuộc mẫu hoá đơn nên quán không tắt được.
2. **Báo đỏ gọn.** Bỏ dải đỏ ngang, thay bằng chip "Chưa thu N" có ở mọi cách xem và một dòng ở đầu cột phải, bấm mới xổ danh sách theo ngày. Thẻ đặt bàn hai dòng + nút chính, bấm vào chữ mới hiện phần còn lại.
3. **Tab Đặt trước của nhân viên.** RPC chỉ đọc `list_staff_preorders_today` (mig 174): khách đã xác nhận, chưa đến, của ngày kinh doanh hôm nay. Không trả số điện thoại, không trả giá. Hai cách xem: theo bàn, gom món.

## Không làm
- Không cho nhân viên sửa món hay bấm "Khách đã đến".
- Không đổi công thức tiền, không đổi RPC thu tiền.

## Cách khác đã bỏ
- Mở `list_reservation_preorder_queue` cho nhân viên: hàm đó trả số điện thoại khách và tiền.
- In trong cùng lệnh thu tiền ở server: quán in bằng trình duyệt không dùng được, và lỗi in sẽ dính vào việc thu.

## Lên thật
Migration 174 chỉ thêm một hàm đọc. Nên áp migration trước web; web lên trước thì tab Đặt trước báo "máy chủ chưa có phần này", các màn khác vẫn chạy.
