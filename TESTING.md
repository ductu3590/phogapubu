# MEVO — Mục lục checklist test

> Mỗi Sprint có file test riêng trong `docs/testing/<tên-đợt>/`; ở đây chỉ có link + trạng thái.
> Checklist của các Sprint đã PASS và đã khép (Sprint 0–5, SA, PM, BL-0..4, UI, POS, ST, MA, PA, A04…)
> đã xoá khỏi cây thư mục ngày 2026-11-11 — xem lại bằng `git log --diff-filter=D -- docs/testing TESTING.md`.

## Chờ test

- ✅ [Yên Garden — Thao tác bàn có hình, đổi bàn hai khách đặt, bàn mới đúng dãy (Đợt 1)](docs/testing/thao-tac-ban/DOT-1.md) — PASS 2027-01-02 trong Docker; chưa lên mevo.vn, mig 175 chưa áp lên máy chủ thật
- ⏳ [Thu tiền tự in hoá đơn, báo đỏ gọn lại, nhân viên xem món đặt trước (trong Docker)](docs/testing/in-bill-bao-do/TEST.md) — Playwright đạt trong Docker; anh Tú duyệt đưa thẳng lên 2027-01-01, mig 174 đã áp prod; còn in thử giấy ở quán
- ✅ [Phiếu món đặt trước: tên khách, bàn, giờ đến](docs/testing/dat-ban/PHIEU-DAT-TRUOC.md) — PASS hết 1–4 ngày 2026-12-30, mig 173 đã áp prod
- ✅ [Lớp đọc mới Đợt 1 — POS và màn nhân viên (trong Docker)](docs/testing/lop-doc-moi/DOT-1.md) — PASS 2026-12-30; mig 170–171 đã áp prod 2026-12-30; link xem trước anh Tú PASS và duyệt lên mevo.vn 2026-12-30; các bước [lên production](docs/testing/lop-doc-moi/LEN-PRODUCTION.md)
- ✅ [Yên Garden chỉnh sửa Đợt 4 — bàn đã bỏ, mẫu hoá đơn](docs/testing/yg-chinh-sua/DOT-4.md) — agent ✓ test web, test SQL, so ảnh hoá đơn, bài trình duyệt Bảo Lương; mig 168–169 đã áp prod 2026-12-29; anh Tú PASS Test 1–3 2026-12-30; PASS mẫu trong hộp Cài đặt 2026-12-30; PASS Test 5–6 (Cài đặt chung kiểu danh mục) 2026-12-30; đã lên mevo.vn 2026-12-30; PASS Test 4 (giấy) 2026-12-30
- ✅ [Yên Garden chỉnh sửa Đợt 3 — nhân viên xin huỷ món, phiếu huỷ](docs/testing/yg-chinh-sua/DOT-3.md) — agent ✓ 2.362 test web, 67 test đua, 6 bài trình duyệt Bảo Lương; mig 165–167 đã áp prod 2026-12-29; anh Tú PASS Test 1–5 (2026-12-29), đã gộp main; PASS Test 6 (giấy) 2026-12-30
- ✅ [Kênh báo trực tiếp im lặng sau khi tải trang](docs/testing/yg-chinh-sua/KENH-NGHE.md) — agent ✓ 2.237 test admin-web + bài trình duyệt Bảo Lương; anh Tú PASS Test 1–3 (2026-12-29), đã vào main cùng Đợt 3 (cb51ca9)
- ✅ [Tốc độ mở Cài đặt / Báo cáo / Kho / Hoá đơn](docs/testing/yg-chinh-sua/TOC-DO.md) — agent ✓ 2.226 test + bản dựng thật; anh Tú PASS Test 1–4 (2026-12-28), Test 5 (2026-12-29); đã lên mevo.vn 2026-12-29 (main 8f3028f)
- ✅ [Yên Garden chỉnh sửa Đợt 2 — sơ đồ theo làn, tên khách, ghi chú bàn](docs/testing/yg-chinh-sua/DOT-2.md) — agent ✓ unit test, test đua, bài trình duyệt; mig 159–164 đã áp; anh Tú PASS Test 1–6 (2026-12-28), đã lên mevo.vn 2026-12-28 và xếp dọc bàn Yên Garden theo lệnh anh Tú; Test 8 (thanh trên POS một hàng) PASS 2026-12-30; Test 7 (xếp bàn mặt sàn chung) PASS 2026-12-30
- ✅ [Yên Garden chỉnh sửa Đợt 1 — hai nút thêm món, lý do bỏ món, gộp món, tên người gọi](docs/testing/yg-chinh-sua/DOT-1.md) — agent ✓ unit test + 44 bài trình duyệt trên Bảo Lương; mig 156–158 đã áp; đã lên mevo.vn; anh Tú PASS hết cả lượt giấy 2026-12-28
- ✅ [POS — nút phương thức thu tiền viết tắt TM / CK / KH / NỢ](docs/testing/pos-nut-thu-tien/NUT-THU-TIEN.md) — PASS 2026-12-28 (anh Tú)
- ⏳ [POS báo "Điều chỉnh" khi khách sửa lịch đặt bàn](docs/testing/dat-ban/POS-BAO-XIN-DOI.md) — agent ✓ unit test + RPC thật; chờ anh Tú Test 1–3 (Test 1 trước 17:00 19/11)

- ✅ [Mất mạng Đợt 1 — POS báo mất mạng + tờ quy trình](docs/testing/mat-mang/DOT-1.md) — PASS 2026-11-18 (anh Tú)
- ⏳ [Màn nhân viên — câu báo gửi đơn, nhãn món ghi tay, mã đơn](docs/testing/staff-chu/STAFF-CHU.md) — agent ✓ unit test; chờ anh Tú S1–S5 (chưa merge)
- ✅ [POS tab Sơ đồ (lưới bàn kiểu KiotViet, ghim màn mặc định)](docs/testing/pos-so-do-ban/POS-SO-DO-BAN.md) — PASS hết (T1–T8) 2026-11-17; đã merge main
- ✅ [Công nợ nhà cung cấp + trả nhiều phiếu một lần (mig 143–146)](docs/testing/cong-no-ncc/CONG-NO-NCC.md) — PASS hết 2026-11-17 (agent Playwright A1–A5, B1–B12, B14, C1–C4; anh Tú B13); đã merge main
- ✅ [Báo cáo — giao diện mới (biểu đồ, % so với kỳ trước)](docs/testing/bao-cao-chuyen-nghiep/BAO-CAO-UI.md) — Test 1–7 PASS 2026-11-17 (anh Tú); Test 8 (đợt dọn nốt) PASS 2026-11-17
- ⏳ [POS — "+ Mở bàn" trên Timeline, rail gọn, Báo cáo thành trang (RAIL-1)](docs/testing/pos-rail/RAIL-1.md) — A–F PASS 2026-11-16 (anh Tú); nhóm G (xoá bàn đã có đơn + chọn nhiều bàn, mig 141–142 đã áp prod) agent ✓ G1–G6, chờ anh Tú G7 + xem lại; nhánh `claude/timeline-ui-buttons-43fcde`, chưa commit
- 👉 [**Trước go-live: việc còn lại của anh Tú, gom theo màn / thiết bị**](docs/testing/TRUOC-GO-LIVE.md) — T-002 2026-11-15; hạn 24/11

- ✅ [Yên Garden — DB chặn người chưa đổi mật khẩu (mig 137)](docs/testing/yen-garden/TAI-KHOAN-DB.md) — PASS 2026-11-13 (anh Tú); mig 137 đã áp prod 2026-11-13; đã merge main (chưa push / deploy)
- ✅ [Yên Garden — Tài khoản + bắt đổi mật khẩu lần đầu](docs/testing/yen-garden/TAI-KHOAN.md) — PASS 2026-11-13 (anh Tú); 5 tài khoản đã tạo prod; đã merge main cùng mig 137 (chưa push / deploy)
- ⏳ [Yên Garden — Đóng/mở lại bàn + khoá cấu hình quy trình cho chủ quán](docs/testing/yen-garden/FIX-BAN-CAU-HINH.md) — ⏳ agent ✓ 6/23 bài (B1–B3, B6, C1, C5; DB 138/139 15/15), chờ anh Tú 17 bài (A1–A11, B4–B5, B7, C2–C4); mig 138 + 139 đã áp prod
- ⏳ [Dọn codebase sau audit](docs/testing/audit-cleanup/AUDIT-1.md) — ⏳ agent ✓ A6, A9, C3 (+ A7/A8 phần "ô đã bỏ"), chờ anh Tú A1–A5, A7–A8, A10, B1–B5, C2, C3 (xoá function trên Dashboard); mig 130 đã áp prod 2026-11-11
- ✅ [Thay đổi theo 14 câu trả lời + nhân viên chỉ thêm bàn vào mâm](docs/testing/audit-cleanup/AUDIT-2.md) — PASS 2026-11-12 (anh Tú); mig 133 đã áp prod
- ✅ [Test đua nhiều kết nối cho RPC tiền](docs/testing/audit-cleanup/RACE.md) — 48/48 xanh (2026-12-28; 40/40 ngày 2026-11-12 sau khi mig 132 vá 2 lỗi); chạy lại: `cd admin-web && npm run test:race`
- ✅ [In bếp do máy chủ tự xếp](docs/testing/audit-cleanup/IN-BEP-SERVER.md) — PASS 2026-11-12 (anh Tú); mig 131 đã áp prod
- ✅ [Bản cài phần mềm in (MEVO In 0.2.0)](docs/testing/dot1/C-cai-dat-phan-mem-in.md) — PASS 2026-11-12 (anh Tú)
- [Đợt 1 C-0 — Máy in thật](docs/testing/dot1/C-0-may-in-that.md) — anh Tú báo in được (Canon 2900 + 2 trạm PDF, 2026-11-11); chưa điền số đo, chưa thử máy nhiệt 80mm — ⏳ agent không làm được phần nào (đo máy thật), chờ anh Tú khi lắp 24–25/11
- ⏳ [Đợt 1 C Part 2 — gọi in](docs/testing/dot1/C-part2-goi-in.md), [in ghép](docs/testing/dot1/C-part2-in-ghep.md) — agent ✓ logic cả 31 bài, chờ anh Tú ~13 bài cần máy in / phần mềm in thật (khi lắp máy 24–25/11)
- ⏳ [Đợt 1 — VietQR nền](docs/testing/dot1/vietqr-nen.md), [VietQR ghép](docs/testing/dot1/vietqr-ghep.md) — agent ✓ nền 1/7, ghép 7/10; chờ anh Tú nền 6 bài (2–7) + ghép 3 bài (6–8, cần app ngân hàng + máy nhiệt thật)
- ⏳ [Đợt 1 — Thu tiền kết hợp](docs/testing/dot1/thu-tien-ket-hop.md) — agent ✓ bài 8, 9 bằng test đua `npm run test:race` (40/40, 15/11), bài 11, 14, 15 bằng DB 112a/112b; chờ anh Tú bài 1–7 (thu thật), bài 12 (Bỏ bàn, chưa có test cho đường đóng phiên sau mig 129), bài 13 (BẮT BUỘC, ngắt Wi-Fi), bài 10 (xem lướt) + SQL bất biến; bài 8, 9, 11 tuỳ chọn; đã sửa checklist (4 lựa chọn, bài 14 không dựng lại được)
- ⏳ [Đợt 1 C Part 1 — In hai nơi](docs/testing/dot1/C-part1-in-hai-noi.md) — agent ✓ DB mig 114 (bài 2, 5, 7, 11, 12), bài 3 lỗi thời (mig 121), chờ anh Tú 4, 6, 8, 9, 10, 1 (cần phần mềm in thật)

- ⏳ [Thu phóng sơ đồ POS, xác nhận món đã ra, hỏi họ tên nhân viên](docs/testing/zoom-mon-ra/ZOOM-MON-RA.md) — PASS hết Test 1–7 trong Docker (2026-12-30), mig 172 đã áp prod 2026-12-30; web lên mevo.vn và PASS 2026-12-30; PASS Test 8 (ẩn xin huỷ món đã ra) 2026-12-30
- ⏳ [POS — Chọn món cho đặt bàn chưa đến (T-008, T-009)](docs/testing/dat-ban/CHON-MON-DAT-BAN.md) — chờ áp mig 153–155 rồi anh Tú test 1–6

## Vừa xong (giữ tới khi Yên Garden go-live)

- ✅ [Mini App — đường dự phòng lọc bàn theo quán (T-007)](docs/testing/mini-app-core/BOOTSTRAP-DU-PHONG.md) — PASS 2026-11-15
- ✅ [Yên Garden — nhập menu dự thảo lần 1 (117 món, giá mẫu)](docs/testing/yen-garden/MENU-DU-THAO-1.md) — PASS 2026-12-17 (anh Tú); dữ liệu prod
- ✅ [Yên Garden — màn chờ khởi động chỉ còn dòng chữ MEVO.VN](docs/testing/yen-garden/MAN-CHO-KHOI-DONG.md) — PASS 2026-11-19 (main c8e6f02, đã gộp worktree Yên Garden)
- ✅ [Mini App — chữ "Lưu ý quan trọng" + nút "Xác nhận" khi đặt món trước](docs/testing/yen-garden/LUU-Y-DAT-MON-TRUOC.md) — PASS 2026-11-19 (main 18996fe, đã gộp worktree Yên Garden)
- ✅ [Yên Garden — Giao diện mới theo Apple HIG (font, Trang chủ, Gọi món, Đơn gọi)](docs/testing/yen-garden/GIAO-DIEN-HIG.md) — PASS 2026-11-19 (nhánh claude/yg-astryx-redesign-67a515, 1c7b876, chưa gộp main, chưa zmp deploy)
- ✅ [Yên Garden — Mini App (theme garden, tải nhanh, gọi thêm bia)](docs/testing/yen-garden/MINI-APP.md) — PASS A–E 2026-11-15 (nhóm F làm khi zmp deploy)
- ✅ [Yên Garden — Báo cáo](docs/testing/yen-garden/BAO-CAO.md) · [Sổ thu chi + ca](docs/testing/yen-garden/THU-CHI.md) · [Công nợ](docs/testing/yen-garden/CONG-NO.md) — 0 FAIL (2026-11-10)
- [Yên Garden — Kho](docs/testing/yen-garden/KHO.md) · [Vai Quản lý](docs/testing/yen-garden/QUAN-LY.md) · [Cấu hình + in tự động](docs/testing/yen-garden/CFG.md)
- ✅ [Giảm giá theo món / danh mục](docs/testing/menu-discount/MD-1.md) — PASS 2026-11-10
- ✅ [Chuyển bàn](docs/testing/chuyen-ban-giam-gia/CB-1.md) · [Chuyển cả mâm](docs/testing/chuyen-ban-giam-gia/CB-2.md) · [Giảm giá hoá đơn](docs/testing/chuyen-ban-giam-gia/GG-1.md)
- ✅ [Đợt 1 B1 — Ngày kinh doanh](docs/testing/dot1/B1-ngay-kinh-doanh.md)
