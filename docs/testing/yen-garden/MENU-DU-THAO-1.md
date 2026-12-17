# Yên Garden — nhập menu dự thảo lần 1 (2026-12-17)

**Đã làm (chỉ dữ liệu, không đổi code, không cần deploy):**
- Nhập 11 danh mục / 117 món từ `Dự thảo menu lần 1.xlsx` vào quán Yên Garden trên prod.
- Giá trong file ghi "Demo" → **giá MẪU** do agent đặt (20k–395k), chủ quán sửa ở `/admin` → Thực đơn.
- Món đánh dấu best seller (6 món) → nhãn `best_seller`.
- Tên: viết hoa chữ đầu; mục Vịt thêm chữ "Vịt" ("Vịt nướng muối ớt", "Tiết canh vịt"…); danh mục "Cơm - mỳ - miên" → "Cơm - Mỳ - Miến"; "Khai vị chờ (đặt sẵn trên bàn)" → "Khai vị chờ" (anh Tú yêu cầu).
- SKU theo danh mục: KV, SL, MN, BO, CHIM, GA, VIT, SNB, RAU, CMM, LAU (`MN-001`…). Phiếu in về trạm mặc định "Bếp".
- 2 danh mục "Nướng (mẫu)", "Lẩu (mẫu)" đã **ẩn** (`is_active = false`), chưa xoá (290 bill mẫu còn trỏ tới). "Bia & đồ uống (mẫu)" (3 món) **bật lại** theo lời anh Tú, xếp cuối (thứ 12) — giữ nút gọi thêm bia. Dữ liệu quản trị mẫu giữ nguyên.

**Hoàn tác nếu cần:** `update menu_categories set is_active = true where store_id = 'e1847559-…' and name like '%(mẫu)';`
và xoá 11 danh mục mới (chưa có đơn nào dùng).

## Test 1 — POS (`/admin/pos`, đăng nhập tài khoản Yên Garden)
1. Mở một bàn → Gọi món: thấy đúng 12 danh mục theo thứ tự Khai vị chờ → Salad → Món nhậu → Bò → Chim → Gà → Vịt Lục Yên → Set nướng tại bàn → Rau → Cơm - Mỳ - Miến → Lẩu → Bia & đồ uống (mẫu).
2. Không còn thấy "Nướng (mẫu)", "Lẩu (mẫu)".
3. Gọi "Lẩu sườn sấu" (320.000đ) + "Bò tiêu đen bản gang (bò Úc)" (220.000đ) → tổng 540.000đ, phiếu in ra đúng tên + giá.

## Test 2 — Mini App (bản dev hoặc bản Zalo của Yên Garden)
1. Quét QR bàn → menu hiện 12 danh mục như trên; chỉ còn mục "Bia & đồ uống (mẫu)" mang chữ (mẫu).
2. Món best seller có nhãn: Đậu non Yên garden, Chấn thủy trộn Yên garden, Bò tiêu đen bản gang, Lẩu sườn sấu, Lẩu thanh xuân, Lẩu gà hành tăm.
3. Đặt 1 món → đơn hiện ở POS đúng tên + giá.
4. Gọi 1 món bia (VD Tiger Crystal lon) → lần sau mở giỏ thấy dải gợi ý "gọi thêm" đúng món bia đó.

## Test 3 — Admin Thực đơn (`/admin` → Thực đơn)
1. Sửa giá 1 món (VD "Nem tôm" 90.000 → 85.000) → lưu → POS và Mini App hiện giá mới sau khi tải lại.

## Lưu ý cho anh
- Đồ uống hiện chỉ có 3 món mẫu (Bia hơi Hà Nội 15k, Tiger Crystal lon 25k, Trà chanh sả mật ong 30k) — có menu đồ uống thật thì thay.
- Tên có thể gõ nhầm, em GIỮ NGUYÊN chờ anh xác nhận: "Salat rong nho trứng **cải** hồi" (cá hồi?), "Sườn **chiêu** tiêu tỏi" (chiên?), "Chả lá **nốt** bò" (lốt?), "**Chấn** thủy" (chân?), "Salat" vs danh mục "Salad".
