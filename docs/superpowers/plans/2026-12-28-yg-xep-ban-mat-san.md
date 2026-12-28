# Xếp bàn trên một mặt sàn chung, tự kẻ vạch — thiết kế ngắn và kế hoạch

**Nguồn:** anh Tú 2026-12-28, sau khi xem Đợt 2: "Trong mục xếp bàn, hiển thị toàn bộ bàn như sơ đồ bán hàng, sau đó cho phép
người dùng kéo thả như hiện nay, người dùng được tool kẻ vạch để tạo khoảng trống. Hiện tại 3 làn hiện theo chiều ngang. Nhưng quán
lại đang muốn hiển thị theo chiều dọc." Trả lời câu hỏi: **một mặt sàn chung**, từ trái qua VIP, Trong nhà, Sân trung tâm, Vườn thông;
vạch **kẻ từng đoạn** (kéo giữa hai bàn, ngang hoặc dọc, chỗ có vạch giãn ra, bấm vào vạch để xoá).
Thay một phần mục 4.8 của thiết kế 2026-12-27.

## Hành vi

- **Hai kiểu lưu** (`stores.table_layout_mode`): `areas` (như cũ: mỗi khu một lưới riêng) và `canvas` (mọi bàn chung một lưới 12 cột ×
  200 hàng, `tables.pos_x/pos_y` là toạ độ chung). Quán chưa lưu lần nào ở màn mới thì vẫn `areas`, màn bán hàng y như Đợt 2.
- **Mở Xếp bàn** khi đang `areas`: bản nháp dựng sẵn bằng cách xếp chồng các khu từ trên xuống đúng như màn bán hàng, có sẵn vạch ngang
  suốt 12 cột giữa hai khu. Chỉ khi bấm **Lưu sơ đồ** mới chuyển sang `canvas`.
- **Màn Xếp bàn:** thấy toàn bộ bàn, đủ 12 cột, thêm 1 hàng trống ở cuối, ô trống viền đứt. Hai chế độ: **Kéo bàn** (mặc định; kéo
  thả, thả lên bàn khác thì đổi chỗ, phím mũi tên như cũ) và **Kẻ vạch** (kéo dọc theo khe giữa các ô thì ra vạch; bấm vào vạch để
  xoá; nút **Xoá hết vạch**). Tạo / đổi tên khu, phân bàn vào khu giữ nguyên. Kéo bàn KHÔNG đổi khu của bàn.
- **Màn bán hàng** ở "Tất cả" (không lọc, không tìm) khi `canvas`: đúng vị trí đã xếp, chỉ vẽ tới cột và hàng cuối có bàn, khe có
  vạch giãn ra, tên khu ghi phía trên bàn trên cùng bên trái của khu. Ô bàn dùng nguyên `GridTile` với dải `guest`. Đang lọc hoặc tìm:
  lưới liền như cũ, trong khu xếp theo tên bàn (S11, S12…, không phải S11, S21).
- Điện thoại (< 768px): không giữ chỗ, dùng lưới liền theo khu. Từ 768px: giữ chỗ, ô hẹp nhất 104px; không đủ chỗ thì vùng bàn cuộn
  ngang trong khung của nó, trang không cuộn ngang.
- **Vừa màn 1920×1080 cho Yên Garden:** 8 cột × 6 hàng, 3 vạch dọc, phải ≤ 786px cao, vùng bàn rộng 1404px. Ô cao 120px giữ nguyên.

## Giao kèo giữa hai phần

Snapshot (`pos_get_floor_layout`) thêm hai khoá: `mode: 'areas' | 'canvas'`, `lines: FloorLine[]`.

```ts
/** v: khe TRƯỚC cột `at` (1..11), chạy từ hàng `from` tới hàng `to` (tính cả hai đầu, 0..199).
 *  h: khe TRƯỚC hàng `at` (1..199), chạy từ cột `from` tới cột `to` (0..11). */
export type FloorLine = { dir: 'v' | 'h'; at: number; from: number; to: number }
```

RPC mới `pos_save_floor_canvas(p_version integer, p_areas jsonb, p_tables jsonb, p_lines jsonb) RETURNS jsonb`, trả snapshot mới.

## Phần A — cơ sở dữ liệu

Files: `supabase/migrations/163_floor_canvas.sql`, `supabase/migrations/164_floor_layout_mode.sql`,
`supabase/tests/163_floor_canvas.test.mjs`, `supabase/tests/prod-defs/` theo cách mig 160 làm.

1. **163:** cột `stores.table_layout_mode text NOT NULL DEFAULT 'areas' CHECK (… IN ('areas','canvas'))`,
   `stores.table_layout_lines jsonb NOT NULL DEFAULT '[]'`. Hàm mới `pos_save_floor_canvas`: tìm quán của CHỦ QUÁN đúng như
   `pos_save_floor_layout` (gồm `operator_password_ok()`); kiểm `p_lines` (mảng, ≤ 300 phần tử, đúng tầm ở giao kèo, số nguyên,
   from ≤ to, không trùng hệt); kiểm hai bàn không chung ô trên TOÀN quán; gọi `pos_save_floor_layout(p_version, p_areas, p_tables)`
   (nó lo khoá, phiên bản, khu, ghi vị trí); UPDATE hai cột mới; `RETURN pos_get_floor_layout()`. Lỗi tiếng Việt:
   'Vạch kẻ không hợp lệ', 'Có hai bàn chồng nhau trên sơ đồ'. Chỉ lưu đúng 4 khoá của mỗi vạch.
   REVOKE FROM PUBLIC, anon, authenticated rồi GRANT authenticated.
2. **164:** vá tại chỗ `pos_get_floor_layout` (`pg_get_functiondef` + `replace` + `EXECUTE`, neo khớp đúng một lần, không thì RAISE), thêm
   `mode`, `lines` ngay sau `'version', s.table_layout_version,`. Định nghĩa prod 2026-12-28: md5 `953a23698972531e36a909fd3f1bdf4e`
   (hàm lưu: `aecb971b1c0e406464d2a187612398d5`).
3. Test PGlite: chủ quán lưu và đọc lại đúng; thu ngân, quản lý, nhân viên, anon bị từ chối; sai phiên bản không ghi gì; hai bàn khác khu
   chung ô bị từ chối; từng kiểu vạch sai bị từ chối và không ghi gì; lưu bằng RPC cũ sau đó không làm mất vạch và chế độ; quán khác
   không đổi; 164 lệch neo thì RAISE và chạy lần hai thì RAISE.

## Phần B — mã web

Files: Create `admin-web/lib/floor-canvas.ts` + test, `admin-web/app/admin/pos/floor-canvas.tsx` (mặt sàn ở màn bán hàng),
`admin-web/app/admin/pos/floor-arrange.tsx` (màn Xếp bàn) + test render. Modify `lib/area-layout.ts`, `lib/actions/floor-layout.ts`,
`lib/pos-browser-reads.ts` nếu cần, `app/admin/pos/use-floor-layout.ts`, `area-controls.tsx`, `floor-grid.tsx`, `pos-client.tsx`,
`lib/pos-floor-grid.ts`, `reservation-table-picker.tsx` (thứ tự trong khu khi `canvas`). `floor-map.tsx` chỉ còn màn xếp bàn dùng: xoá khi
thay xong, chuyển kiểu `TableState` sang chỗ hợp lý.

1. Lib thuần, test trước:
   - `canvasFromAreas(areas, tables): { tables: AreaPlacedTable[]; lines: FloorLine[] }`: xếp chồng khu theo thứ tự màn bán hàng đang vẽ,
     bỏ hàng trống, vạch h suốt 0..11 trước hàng đầu mỗi khu trừ khu đầu.
   - `placeOnCanvas(tables)`: mọi bàn chung một lưới; bàn trùng ô hoặc chưa có chỗ vào ô trống đầu tiên; không bao giờ mất bàn.
   - `moveOnCanvas(tables, id, x, y)`: đổi chỗ khi ô đã có bàn, kể cả bàn khác khu; `area_id` giữ nguyên.
   - `addLine(lines, line)` gộp đoạn cùng khe chồng hoặc nối nhau; `removeLine(lines, line)`; `cleanLines(value: unknown): FloorLine[]` bỏ
     phần tử hỏng từ máy chủ.
   - `canvasTracks(...)`: bề rộng khe từng cột / hàng; khe thường 8px, khe có vạch 20px, hàng có tên khu cộng 20px. Dùng CHUNG cho hai màn.
   - `lineFromDrag(...)`: hướng theo chiều kéo dài hơn, khe gần điểm bắt đầu nhất, phủ các ô đã kéo qua; kéo dưới nửa ô thì null.
   - `canvasHeight(...)`; test: Yên Garden 8 cột × 6 hàng + 3 vạch dọc + tên khu ≤ 786.
2. `use-floor-layout`: `begin()` dựng nháp canvas; `save()` gọi `pos_save_floor_canvas`; Huỷ trả về bản đã lưu; `transfer` không đổi chỗ bàn;
   máy khác đổi sơ đồ (gồm vạch) thì báo như cũ, không đè nháp. Máy chủ chưa có hai khoá mới thì coi là `areas` và `[]`.
3. Hai màn như mục Hành vi. Vạch trong chế độ Kẻ vạch là `button` có `aria-label` dạng "Xoá vạch dọc giữa cột 3 và 4", vùng bấm rộng ít nhất
   16px, xoá được bằng phím; ở màn bán hàng `aria-hidden`. Màu `slate-400`, dày 2px. Đang kéo phải thấy vạch xem trước.
   Các chế độ chọn bàn ở màn bán hàng (đặt bàn, ghép bàn, gộp bill) giữ nguyên nhờ dùng chung `renderTile`.
4. Kiểm bằng hình: trang tĩnh Chromium (không cần server), dữ liệu Yên Garden theo thứ tự anh Tú chọn: V1–V3 cột 0; N1–N6, N7–N11 cột 1–2;
   S11–S15, S21–S25, S31–S34 cột 3–5; T1–T4, T5–T8 cột 6–7; vạch dọc trước cột 1, 3, 6. Chụp màn bán hàng 1404px và màn Xếp bàn, tự xem ảnh.

## Sau hai phần

Soát cả hai phần → sửa → áp 163, 164 lên prod (so md5 trước) → gộp phần B vào `feat/yg-dot-2` khi anh Tú không còn test dở → e2e: sửa bài
xếp bàn cũ trong `pos-so-do.spec.ts`, bài mới `e2e/yg-xep-ban.spec.ts` trên Bảo Lương (chép lại vị trí, chế độ, vạch của quán trước khi
chạy và trả lại nguyên vẹn sau khi chạy, kể cả khi hỏng) → phiếu test. Xếp thật cho Yên Garden: hỏi anh Tú trước.
