# Yên Garden Đợt 2: Sơ đồ theo làn, tên khách, ghi chú bàn — Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sơ đồ POS nhìn giống quán (từng khu, từng làn, có vạch kẻ), mỗi bàn hiện tên khách gõ tay và ghi chú, nhập mâm không làm mất tên khách.

**Architecture:** DB thêm hai cột ở phiên và một RPC sửa; tên hiện vẫn đi qua `guest_name` của `list_open_table_sessions` nên các màn đang hiện tên khách không phải sửa. Sơ đồ có hai kiểu xếp: theo làn (đang xem đủ bàn) và xếp liền như nay (đang lọc trạng thái hoặc tìm bàn); hàm thuần quyết kiểu và vị trí, thành phần chỉ vẽ.

**Tech Stack:** Next.js 16, React 19, Tailwind 4, vitest (node, `renderToStaticMarkup`, không có DOM), PostgreSQL/Supabase, PGlite + `node --test`, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-27-yen-garden-chinh-sua-sau-cai-dat-design.md`, mục 4.2, 4.3, 4.8, 6, 7.

## Global Constraints

- Mọi chữ người dùng thấy bằng tiếng Việt; comment tiếng Việt cho logic khó.
- Trước khi viết code web: đọc hướng dẫn liên quan trong `admin-web/node_modules/next/dist/docs/`.
- Tên khách ≤ 60 ký tự, ghi chú ≤ 200 ký tự, cả hai null được. Không in lên bill hay phiếu bếp. Không trả cho Mini App.
- Thu ngân, quản lý, chủ quán và nhân viên phục vụ đều sửa được cả hai.
- Không sửa `collect_table_bill`, `close_table_session_core`, luật giữ bàn (60 phút trước giờ đến), `gridTileAction`.
- Migration mới: 159, 160, 161; kiểm lại số mới nhất trên prod trước khi tạo file. Vá hàm sống bằng `pg_get_functiondef` + `replace` + `EXECUTE`, neo theo bản đang chạy trên prod, sai số lần khớp thì `RAISE`. Không sửa migration cũ. DB phải chạy được với web cũ.
- RPC mới `REVOKE … FROM PUBLIC, anon, authenticated`, rồi chỉ `GRANT EXECUTE` cho `authenticated`. Khoá phiên rồi mới kiểm `status = 'open'`.
- Server action trả `{ok, error}`, không ném. Lỗi hiện ngay trong hộp đang mở.
- Bảo Lương đổi theo (cùng mã), phải kiểm lại; nhánh trả trước giữ hành vi. Thử trên Bảo Lương, không thử trên Yên Garden.
- Tên khách, ghi chú chưa vào bản dự phòng lúc mất mạng ở đợt này.
- Commit `feat:` / `fix:` / `chore:`, không thêm dòng ghi công, không kèm `.claude/settings.json`. Không push, không đưa lên production, không sửa vị trí bàn trên prod khi anh Tú chưa bảo.

## Quyết định thêm khi lập kế hoạch

1. `set_session_info` hiểu `NULL` là "không đổi", chuỗi rỗng là "xoá". Giao diện chỉ gửi ô đã sửa, nên thu ngân gõ tên và nhân viên gõ ghi chú cùng lúc không đè nhau.
2. Xoá trống tên ở bàn khách đặt thì hiện lại tên trong đặt bàn.
3. Nhập mâm chuyển luôn đặt bàn của mâm nguồn sang mâm đích. Hôm nay đặt bàn nằm lại ở mâm đã đóng: mất tên, mất số khách, và không bao giờ thành "hoàn tất" khi thu tiền. Hai mâm đều có đặt bàn thì số khách cộng lại; chỉ một đặt bàn được đóng lúc thu tiền (giới hạn có sẵn của `close_table_session_core`, không sửa ở đây).
4. Màn không đủ rộng cho làn dài: chỉ làn đó xuống dòng (bỏ chỗ trống), làn ngắn vẫn đứng đúng cột.
5. Ô rộng tối đa 200px, để khu ít bàn không thành ô khổng lồ.

## Review Focus

1. Hai người sửa cùng bàn, một người tên, một người ghi chú → giữ cả hai (Task 1).
2. Bàn vừa bị thu hoặc bỏ lúc hộp đang mở → "Bàn đã đóng, không sửa được nữa", chữ đã gõ còn trong hộp (Task 1, Task 3).
3. Tên dài 60 ký tự, tiền 8 chữ số, "Chờ duyệt · 12" kèm gọi nhân viên ở ô 104px → tên được cắt, còn tiền và số lượt không bị cắt (Task 5, Task 6).
4. Bàn chưa có toạ độ, hai bàn trùng toạ độ, bàn thuộc khu đã xoá → vẫn hiện đúng một lần (Task 4).
5. Web mới gặp DB cũ, thiếu `note` → không biểu tượng ghi chú, không "undefined" (Task 2).

## Bản đồ file

| File | Trách nhiệm |
|---|---|
| `supabase/migrations/159_session_customer_info.sql` | tạo: 2 cột + `set_session_info` |
| `supabase/migrations/160_open_sessions_customer_info.sql` | tạo: vá `list_open_table_sessions` |
| `supabase/migrations/161_merge_keeps_customer_info.sql` | tạo: vá `merge_session_into_tray` |
| `admin-web/lib/session-info.ts` | tạo: kiểm và so thay đổi tên / ghi chú |
| `admin-web/components/session-info-form.tsx` | tạo: ô nhập dùng chung cho POS và màn nhân viên |
| `admin-web/lib/floor-lanes.ts` | tạo: chia làn, tính số cột |
| `admin-web/app/admin/pos/floor-lanes.tsx` | tạo: vẽ các khu và làn |
| `admin-web/app/admin/pos/grid-tile.tsx` | tạo: chuyển `GridTile` từ `floor-grid.tsx` sang, hai kiểu dải đỉnh ô |

Test web: `cd admin-web && npx vitest run <file>`. Test SQL, từ thư mục gốc của worktree:
`PGLITE_MODULE="$PWD/admin-web/node_modules/@electric-sql/pglite/dist/index.js" node --test supabase/tests/<file>`.

---

### Task 1: Tên khách và ghi chú trong DB

**Files:**
- Create: ba migration ở bảng trên
- Create: `supabase/tests/prod-defs/160/list_open_table_sessions.sql`, `supabase/tests/prod-defs/161/merge_session_into_tray.sql` (chép nguyên văn `pg_get_functiondef` từ prod)
- Test: `supabase/tests/159_session_customer_info.test.mjs` (dựng DB giả theo `158_open_sessions_guest_and_decision.test.mjs`, nạp thật 159–161)

**Interfaces:**
- Produces: cột `table_sessions.customer_name text`, `table_sessions.note text`, mỗi cột có CHECK độ dài (60 / 200).
- Produces: `set_session_info(p_session_id uuid, p_customer_name text DEFAULT NULL, p_note text DEFAULT NULL) RETURNS jsonb` → `{"ok": true}`.
- Produces: mỗi phiên trong `list_open_table_sessions` có `guest_name` = tên gõ tay, không có thì tên đặt bàn; thêm `note`; `party_size` giữ nguyên.

- [ ] **Step 1: Viết test, chạy thấy đỏ.** Các test và điều phải đúng:
  - `sửa tên và ghi chú`: cắt khoảng trắng đầu cuối; `list_open_table_sessions` trả đúng `guest_name`, `note`.
  - `NULL là không đổi`: gọi chỉ có tên, rồi chỉ có ghi chú → còn cả hai. Chuỗi rỗng hoặc toàn khoảng trắng → cột thành NULL.
  - `tên gõ tay đè tên đặt bàn`: xoá tên gõ tay → hiện lại tên đặt bàn; `party_size` không đổi ở cả hai lúc.
  - `quá dài`: 61 ký tự → `Tên khách tối đa 60 ký tự`; 201 ký tự → `Ghi chú tối đa 200 ký tự`.
  - `quyền`: chủ quán, quản lý, thu ngân, nhân viên của quán gọi được; người quán khác và người lạ bị chặn `Không có quyền sửa bàn này`; `anon` không có quyền EXECUTE.
  - `phiên đã đóng` → `Bàn đã đóng, không sửa được nữa`; phiên không tồn tại → `Không tìm thấy bàn`.
  - `nhập mâm`, mỗi dòng một ca:

    | Mâm đích | Mâm nguồn | Sau khi nhập |
    |---|---|---|
    | không tên | gõ tay "Chị Hoa" | "Chị Hoa" |
    | không tên | đặt bàn "Anh Long", 6 khách | "Anh Long", 6 khách; `reservations.session_id` = mâm đích |
    | đặt bàn "Anh Nam" 4 khách, đến sau | đặt bàn "Anh Long" 6 khách, đến trước | "Anh Nam", 10 khách |
    | gõ tay "Anh Nam" | gõ tay "Chị Hoa" | "Anh Nam" |

  - `nhập mâm nối ghi chú`: "gần cửa" + "có trẻ em" → "gần cửa · có trẻ em"; chỉ một bên có thì không có dấu " · "; tổng dài hơn 200 thì cắt đúng 200.
  - `nhập mâm giữ phần cũ`: đơn và bàn vẫn chuyển, giảm giá mâm nguồn vẫn bỏ kèm nhật ký, thu ngân được nhập, nhân viên bị chặn.
  - `vá lần hai hoặc neo lệch` → migration 160 và 161 đều RAISE, hàm không đổi.

- [ ] **Step 2: Viết 159.** Thứ tự trong RPC: `SELECT … FOR UPDATE` phiên → không thấy thì lỗi → `is_store_scoped_operator(store_id)` → `status = 'open'` → kiểm độ dài sau `btrim` → UPDATE. Không đổi `last_activity_at` (sửa ghi chú không phải khách hoạt động).
- [ ] **Step 3: Viết 160.** Neo duy nhất, đúng một lần: `guest_data.guest_name, guest_data.party_size,`. Thay bằng
  `COALESCE(NULLIF(btrim(s.customer_name), ''), guest_data.guest_name) AS guest_name, guest_data.party_size, s.note,`.
- [ ] **Step 4: Viết 161.** Chèn trước `update table_sessions` đóng mâm nguồn, sau khi đã khoá hai phiên và kiểm quyền. Tính trước mọi giá trị rồi mới chuyển đặt bàn:
  - tên đích = tên gõ tay đích → tên đặt bàn đích → tên gõ tay nguồn → tên đặt bàn nguồn. Ghi vào `customer_name` của đích, để đặt bàn chuyển sang không đổi tên đang hiện. Cắt ở 60.
  - ghi chú đích = `left(concat_ws(' · ', NULLIF(đích,''), NULLIF(nguồn,'')), 200)`, rỗng thì NULL.
  - `UPDATE reservations SET session_id = <đích> WHERE session_id = <nguồn>`. Trước khi viết, đọc trên prod các hàm còn dùng `reservations.session_id` (`request_reservation_preorder_print`, `cancel_store_reservation`, `reschedule_reservation`, `get_bills_report`, `delete_tables_keep_history`) và ghi vào báo cáo task là chúng chạy đúng với phiên đích.
- [ ] **Step 5: Chạy test mới và `157_*`, `158_*`, `108_*`, `103b_*`.** Tất cả qua. Cập nhật `103b_baseline_prod_drift.test.mjs` chỉ khi nó liệt kê file `prod-defs`.
- [ ] **Step 6: Chạy `cd admin-web && npm run test:race`** (nhập mâm đụng bill). Qua.
- [ ] **Step 7: Commit** `feat: tên khách và ghi chú của bàn, nhập mâm giữ tên khách (mig 159-161)`

### Task 2: Đọc và sửa thông tin bàn ở web

**Files:**
- Create: `admin-web/lib/session-info.ts`, `admin-web/components/session-info-form.tsx`; test cạnh từng file
- Modify: `admin-web/lib/actions/table-session.ts` (kiểu `OpenTableSession` + action)

**Interfaces:**
- Consumes: RPC và trường ở Task 1.
- Produces: `OpenTableSession.note?: string | null`.
- Produces, `lib/session-info.ts`: `CUSTOMER_NAME_MAX = 60`, `SESSION_NOTE_MAX = 200`, `type SessionInfoPatch = { customerName?: string; note?: string }`,
  `sessionInfoPatch(before: { name: string; note: string }, after: { name: string; note: string }): SessionInfoPatch | null`, `sessionNote(s: { note?: string | null } | undefined): string | null`.
- Produces, `lib/actions/table-session.ts`: `setSessionInfo(sessionId: string, patch: SessionInfoPatch): Promise<SimpleResult>`.
- Produces: `SessionInfoForm({ session, onSaved, onCancel })`, `session` là `OpenTableSession`.

- [ ] **Step 1: Viết test, chạy thấy đỏ.**

```ts
expect(sessionInfoPatch({ name: 'Anh Long', note: '' }, { name: 'Anh Long ', note: '' })).toBeNull()
expect(sessionInfoPatch({ name: 'Anh Long', note: '' }, { name: 'Anh Long', note: 'gần cửa' })).toEqual({ note: 'gần cửa' })
expect(sessionInfoPatch({ name: 'Anh Long', note: 'x' }, { name: '', note: 'x' })).toEqual({ customerName: '' })
expect(sessionNote({})).toBeNull()
expect(sessionNote({ note: '  ' })).toBeNull()
```

  Với action (giả lập `supabase.rpc` theo test action sẵn có): `{ note }` gửi `p_customer_name: null`; nhân viên phục vụ gọi được; lỗi RPC trả `{ ok: false, error }`; mất mạng không ném.

- [ ] **Step 2: Viết hàm và action.** Action dùng `staffClient()` như `setSessionDiscount`, không giới hạn vai POS.
- [ ] **Step 3: Viết form.** Hai ô "Tên khách" (`maxLength` 60) và "Ghi chú" (nhiều dòng, 200, có đếm ký tự). Dòng gợi ý dưới tên: "Xoá trống thì dùng tên khách đã đặt bàn, nếu có." Nút "Đóng" và "Lưu". Không có gì đổi thì "Lưu" chỉ đóng hộp. Giá trị "trước" chốt lúc mở hộp; dữ liệu tải lại giữa chừng không xoá chữ đang gõ. Lỗi hiện trong form, giữ chữ đã gõ. Mất mạng: "Chưa lưu được, kiểm tra lại mạng!"
- [ ] **Step 4: Chạy test, tsc. Commit** `feat: form và action sửa tên khách, ghi chú bàn`

### Task 3: Sửa ở POS và màn nhân viên

**Files:**
- Modify: `admin-web/app/admin/pos/bill-panel.tsx` (đầu hoá đơn, khoảng dòng 263–292), `admin-web/app/staff/tables/tables-client.tsx`, `admin-web/app/admin/pos/pos-client.tsx` (tải lại sau khi lưu)
- Test: tạo `admin-web/app/admin/pos/bill-panel-info.test.tsx`; thêm ca vào `admin-web/app/staff/tables/tables-client.test.ts` sẵn có

**Interfaces:**
- Consumes: `SessionInfoForm`, `sessionNote`; `sessionGuest`, `guestLabel` từ `lib/session-guest.ts`.

- [ ] **Step 1: Viết test, chạy thấy đỏ.**
  - Bill một mâm đang mở có nút `aria-label="Sửa tên khách và ghi chú"`; bill gộp nhiều mâm và phiên hết hạn (`status = 'closed'`) không có nút.
  - Ghi chú hiện đủ chữ ở đầu hoá đơn, không cắt; không có ghi chú thì không có dòng trống.
  - Bill gộp: `Bàn 1 (Anh Long) + Bàn 2`.
  - Màn nhân viên: thẻ bàn hiện `Anh Long · 6 khách` và ghi chú; hộp "Thao tác khác" có dòng "Tên khách và ghi chú" cho cả nhân viên phục vụ (`canReset = false`).
- [ ] **Step 2: POS.** Nút bút chì cạnh tên bàn, vùng bấm ≥ 36px, mở `Dialog` giữa màn "Tên khách và ghi chú · <bàn>". Lưu xong đóng hộp, tải lại, bill vẫn mở ở tab đang xem.
- [ ] **Step 3: Màn nhân viên.** Thêm loại `info` vào `Sheet`; dùng cùng form; lưu xong đóng và tải lại. Phiên hết hạn không có dòng này.
- [ ] **Step 4: Chạy test, tsc. Commit** `feat: sửa tên khách và ghi chú ở đầu hoá đơn và màn nhân viên`

### Task 4: Hàm chia làn

**Files:**
- Create: `admin-web/lib/floor-lanes.ts`, `admin-web/lib/floor-lanes.test.ts`

**Interfaces:**
- Consumes: `GridGroup` từ `lib/pos-floor-grid.ts` (bàn đã có `x`, `y`, đã xếp theo khu).
- Produces:

```ts
export const TILE_MIN = 104, TILE_MAX = 200, TILE_GAP = 8
export type Lane = { y: number; tables: AreaPlacedTable[]; span: number }   // span = x lớn nhất + 1
export type LaneArea = { areaId: string | null; name: string; color: string | null; lanes: Lane[] }
export function usesLanes(status: GridStatus, query: string): boolean
export function laneAreas(groups: GridGroup[]): LaneArea[]
export function laneColumns(areas: LaneArea[], width: number | null): number
export function laneKeepsPlaces(lane: Lane, columns: number): boolean
```

- [ ] **Step 1: Viết test, chạy thấy đỏ.**
  - `usesLanes('all', '')` và `('all', '  ')` đúng; `('busy', '')`, `('all', 'n1')` sai.
  - Bố cục Yên Garden sau khi xếp (VIP 3 bàn một hàng, N 11, S 5 + 5 + 4, T 8) → 4 khu, 6 làn, `span` lần lượt 3, 11, 5, 5, 4, 8.
  - Bố cục hôm nay (V1, V2, V3 dọc) → VIP có 3 làn. Hàng `y` không có bàn bị bỏ (y = 0 và 3 → 2 làn).
  - Ô trống giữ chỗ: bàn ở x = 0, 1, 10 → `span` 11, thứ tự theo x.
  - `laneColumns`: chưa đo (`null`) → `span` lớn nhất. Rộng 1364 và `span` 11 → 11; `span` 12 → 12. Rộng 770 và `span` 11 → 6. Rộng 100 → 1. Công thức `min(span lớn nhất, max(1, floor((width + TILE_GAP) / (TILE_MIN + TILE_GAP))))`.
  - `laneKeepsPlaces`: `span` 5 với 6 cột đúng; `span` 11 với 6 cột sai.
  - Đi qua `layoutByArea` → `buildGridGroups` → `laneAreas` với bàn thiếu toạ độ, hai bàn trùng toạ độ, bàn thuộc khu đã xoá: mỗi bàn xuất hiện đúng một lần, không có hai bàn cùng ô trong một làn, khu đã xoá nằm ở "Chưa phân khu" cuối cùng.

  Ca cuối có thể đỏ thật: `layoutByArea` xếp chỗ theo từng `area_id`, còn "Chưa phân khu" gộp cả bàn không khu lẫn bàn của khu đã xoá, nên hai bàn có thể trùng ô. `laneAreas` phải xử: bàn trùng ô thì dời sang cột trống kế tiếp bên phải trong cùng làn.

- [ ] **Step 2: Viết hàm, chạy test, tsc. Commit** `feat: chia bàn theo khu và làn`

### Task 5: Vẽ Sơ đồ theo làn

**Files:**
- Create: `admin-web/app/admin/pos/floor-lanes.tsx`, `admin-web/app/admin/pos/grid-tile.tsx`
- Modify: `admin-web/app/admin/pos/floor-grid.tsx`, `floor-grid.test.tsx`, `admin-web/app/admin/pos/pos-client.tsx` (chỗ gọi `FloorGrid`), `admin-web/lib/pos-grid-tile.ts` + test

**Interfaces:**
- Consumes: Task 4; `sessionNote` ở Task 2.
- Produces: `GridTileView.note: string | null`; `FloorGrid` thêm prop `lanes: boolean` (POS truyền `usesLanes(gridStatus, gridQuery)`); `GridTile` thêm prop `band: 'area' | 'guest'`.
- Các làn mang `data-lane`, các khu là `<section aria-label={tên khu} data-area-id>`; nút ô giữ nguyên `data-table-id`, `data-visual-state`, `aria-label`.

- [ ] **Step 1: Viết test, chạy thấy đỏ.**
  - `lanes={true}`: có đủ `section` theo thứ tự khu, số `data-lane` đúng, ô ở x = 10 có `grid-column-start:11`, dải đỉnh ô không có tên khu.
  - `lanes={true}`, có khách: dải đỉnh ô có tên + số khách, và tên chỉ xuất hiện một lần trong phần nhìn thấy của ô. Bàn trống: dải trống, không có chữ.
  - `lanes={false}`: giữ các khẳng định hiện có (`minmax(156px, 1fr)`, dải tên khu, tên khách ở dòng 2).
  - Có ghi chú: biểu tượng (lucide `StickyNote`) ở cả hai kiểu; `title` của nút chứa ghi chú; `aria-label` kết thúc bằng `, ghi chú: <nội dung>`. Không ghi chú: `aria-label` y như hiện nay (e2e dựa vào đuôi `: Trống`).
  - Khoá ô, ô đang chọn, `aria-pressed` giống nhau ở hai kiểu.
- [ ] **Step 2: Tách `GridTile` sang file riêng**, chưa đổi gì; test cũ qua.
- [ ] **Step 3: Kiểu dải `guest`.** Dải 22px: tên khách (cắt đuôi) + số khách (không cắt) + biểu tượng ghi chú bên phải. Các dòng dưới dải giống bàn không có tên khách hiện nay: tên bàn, tiền, giờ ngồi / mâm, nhãn. Ô cao 120px như cũ.
  Ô là `@container`; dưới 140px: số khách viết `(6K)`, nhãn "Đang phục vụ" viết "Phục vụ", "Gọi NV" chỉ còn chuông, tiền 15px. Tiền và số lượt chờ duyệt không được cắt.
- [ ] **Step 4: `FloorLanes`.** Đo bề ngang vùng bàn bằng `ResizeObserver` (đã trừ nhãn khu 28px và khoảng cách 8px). Mỗi làn là `grid` với `repeat(<số cột>, minmax(0, 200px))`, khoảng cách 8px, mọi làn cùng số cột để thẳng hàng. Làn giữ chỗ thì đặt `gridColumnStart = x + 1`; làn không giữ được chỗ thì xếp lần lượt, tự xuống dòng.
  Nhãn khu dọc bên trái, chữ và chấm theo màu khu, `title` là tên đủ. Vạch giữa hai làn cùng khu 1px xám nhạt, cả khoảng cao 11px; giữa hai khu 2px đậm hơn, cả khoảng cao 13px. Tổng cho 6 làn Yên Garden: 6×120 + 2×11 + 3×13 = 781px. Vùng bàn ở 1920×1080 ước khoảng 786px (suy từ ghi chú chiều cao trong `floor-grid.tsx`), Task 6 đo lại; không vừa thì hạ ô xuống 118px, không giảm cỡ chữ.
- [ ] **Step 5: Nối vào `pos-client.tsx`.** Lọc theo khu với trạng thái "Tất cả" vẫn vẽ làn của khu đó. Chọn bàn cho đặt bàn, gộp bill, ghép bàn trống đi qua cùng `onTile`, `disabledReason`.
- [ ] **Step 6: Chạy test, tsc. Commit** `feat: Sơ đồ POS theo khu và làn, tên khách và ghi chú trên ô bàn`

### Task 6: Kiểm trên trình duyệt

**Files:**
- Create: `admin-web/e2e/yg-dot-2.spec.ts`
- Modify: `admin-web/e2e/pos-so-do.spec.ts`

- [ ] **Step 1: Áp 159, 160, 161 lên prod** qua Supabase MCP, nguyên văn file, ngoài giờ đông khách, sau khi so định nghĩa hai hàm đang chạy với `prod-defs`. Rồi gọi `list_open_table_sessions` cho Bảo Lương và xem POS đang chạy trên mevo.vn (web cũ) vẫn bình thường.
- [ ] **Step 2: Sửa bài cũ trong `pos-so-do.spec.ts`:**
  - Bài "lưới liền không tiêu đề khu": tách hai. Trạng thái "Tất cả" → mỗi khu một `section`, đúng thứ tự, Khu E2E đủ 18 ô đúng thứ tự; trạng thái "Trống" → các khẳng định dải tên khu 22px như cũ.
  - Bài 1920 "thấy đủ ô không cuộn": Bảo Lương thêm 18 bàn thử có 7 làn nên được cuộn dọc. Giữ kiểm cột phải; chuyển số đo sang bài mới ở Step 3. `measureGrid` lấy số cột theo `data-lane`.
- [ ] **Step 3: Viết `yg-dot-2.spec.ts`.** `beforeAll` đặt toạ độ 18 bàn E2E thành 6 làn 3 bàn, làn đầu ở cột 0, 1, 10; `afterAll` trả `pos_x`, `pos_y` về null. Các bài:
  - `làn (@layout)`: lọc Khu E2E → 6 làn. 1920: ô ở cột 10 thẳng cột, cách ô cột 1 đúng 9 cột; ô rộng ≥ 104px. 1366 và 375: không cuộn ngang, đủ 18 ô.
  - `vừa màn 1920 (@wide-layout)`: chiều cao 6 làn + 3 × (13 − 11) ≤ chiều cao vùng nhìn thấy, tức bố cục 4 khu của Yên Garden cũng vừa.
  - `ô chật không cắt số`: mở bàn, gõ tên 60 ký tự, seed bill 12.500.000đ và 12 lượt chờ duyệt, ép ô 104px → phần tiền và nhãn có `scrollWidth ≤ clientWidth`.
  - `tên và ghi chú`: thu ngân sửa ở hoá đơn → ô, Timeline, Danh sách đổi theo; nhân viên sửa ghi chú ở `/staff/tables` → POS tự hiện, tên giữ nguyên; bill in và phiếu bếp không có ghi chú.
  - `bàn đóng lúc hộp đang mở`: bỏ bàn ở nơi khác rồi bấm Lưu → câu lỗi trong hộp, chữ còn nguyên.
  - `nhập mâm`: bàn khách đặt nhập vào bàn vãng lai → tên và số khách theo sang mâm đích.
  - `ghép, gộp, chọn bàn cho đặt bàn` vẫn bấm được ở kiểu làn.
- [ ] **Step 4: Chạy lần lượt** `pos-so-do`, `yg-dot-1`, `yg-dot-2`; không lỗi console; Bảo Lương sạch dữ liệu thử. Chụp Sơ đồ ở 1920×1080, 1366×768, 375 và xem ảnh bằng mắt.
- [ ] **Step 5: Commit** `test: Sơ đồ theo làn, tên khách và ghi chú trên trình duyệt`

### Task 7: Kiểm toàn bộ và checklist cho anh Tú

- [ ] **Step 1: Chạy** `20-mini-app-test.sh`, `21-mini-app-typecheck.sh`, `30-db-tests.sh`, `40-print-agent.sh` trong `scripts/verify.d/` song song, rồi `10-admin-web.sh` riêng. Tất cả qua.
- [ ] **Step 2: Viết `docs/testing/yg-chinh-sua/DOT-2.md`** (Sơ đồ theo làn; tên khách; ghi chú; nhập mâm; màn nhân viên; ghép / gộp / đặt bàn không đổi), thêm một dòng vào `TESTING.md`. Thêm một dòng `docs/decisions.md`: Sơ đồ hai kiểu xếp, dải đỉnh ô đổi từ tên khu sang tên khách khi xem theo làn, nhập mâm chuyển đặt bàn sang mâm đích.
- [ ] **Step 3: Commit, mở sẵn server, đưa link, dừng chờ anh Tú báo PASS.**

## Sau khi PASS (mỗi việc hỏi anh Tú tại lúc làm)

1. Gộp `main` và đưa lên mevo.vn.
2. Xếp lại bàn Yên Garden trong màn Sắp xếp bàn: V1–V3 thành một hàng; S11–S15, S21–S25, S31–S34 thành ba hàng. Làm được trước hoặc sau khi lên web mới; web cũ chỉ đổi thứ tự ô. Xếp xong mở POS Yên Garden (chỉ xem) ở 1920×1080, đủ 36 bàn không cuộn.
