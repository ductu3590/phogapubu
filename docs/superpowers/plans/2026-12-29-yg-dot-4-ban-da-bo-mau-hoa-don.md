# Yên Garden Đợt 4: Báo cáo bàn đã bỏ, mẫu hoá đơn — Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chủ quán xem lại từng bàn đã bỏ không thu tiền với đủ món, và tự sắp hoá đơn đưa khách (thứ tự, cỡ chữ, đậm, căn lề, lời cuối).

**Architecture:** Báo cáo là một RPC đọc theo mẫu `report_voids` và một tab mới trong khung Báo cáo sẵn có. Mẫu hoá đơn là danh sách khối lưu ở `store_bill_templates`; một hàm thuần làm sạch mẫu, `PrintBill` vẽ theo mẫu; không có mẫu hoặc đọc lỗi thì dùng mẫu gốc, in giống hôm nay.

**Tech Stack:** Next.js 16, React 19, Tailwind 4, vitest, PostgreSQL/Supabase, PGlite, Playwright, ExcelJS (sẵn có).

**Spec:** `docs/superpowers/specs/2026-12-27-yen-garden-chinh-sua-sau-cai-dat-design.md`, mục 4.9, 4.10, 6, 7.

**Thứ tự:** làm sau khi anh Tú PASS Đợt 3 (hai đợt cùng sửa `app/print/agent/[jobId]/page.tsx`).

## Global Constraints

- Mọi chữ người dùng thấy bằng tiếng Việt; comment tiếng Việt cho logic khó. Đọc hướng dẫn liên quan trong `admin-web/node_modules/next/dist/docs/` trước khi viết code web.
- Quán chưa chỉnh gì thì hoá đơn in ra giống hôm nay từng điểm ảnh. Không sửa `get_sessions_bill`, không đổi cách tính tiền.
- Tiền bàn đã bỏ là tiền KHÔNG thu: không cộng vào doanh thu, lãi lỗ, thu chi ở bất kỳ đâu.
- Người xem báo cáo: `is_store_pos_operator`, như tab Món huỷ. Người sửa mẫu: chỉ `is_store_owner_of`. Người đọc mẫu: `is_store_scoped_operator` (ai in được bill).
- Tên người theo `operator_display_name`, không bao giờ hiện email.
- Migration 168, 169. RPC mới `REVOKE … FROM PUBLIC, anon, authenticated`, rồi chỉ `GRANT EXECUTE` cho `authenticated`; bảng mới bật RLS, chỉ `GRANT SELECT` cho `authenticated`.
- Server action trả `{ok, error}`, không ném. Lời cuối bill ≤ 120 ký tự.
- Thử trên Bảo Lương. Commit `feat:` / `fix:` / `chore:`, không dòng ghi công, không kèm `.claude/settings.json`.

## Quyết định thêm khi lập kế hoạch

1. Vạch ngang đi theo khối: khối "HOÁ ĐƠN" và khối Lời cuối có vạch phía trên; cụm Bàn – Món – Tổng tiền giữ vạch như nay. Khối đứng đầu tờ thì không vẽ vạch.
2. Bốn cỡ chữ: Nhỏ 11px, Vừa 12px, Lớn 15px, Rất lớn 20px. Trong cụm món và tổng tiền, dòng phụ nhỏ hơn dòng chính 1px, dòng tổng cộng lớn hơn 3px, đúng tỉ lệ hôm nay.
3. "In thử" chỉ bấm được khi đã lưu, và in phiếu có chữ "PHIẾU IN THỬ" như nay.
4. Dòng "MEVO" luôn ở cuối, không chỉnh được.
5. Sửa kèm (Task 6): `hhmm` ở `admin-web/app/staff/tables/tables-client.tsx` thiếu `timeZone: 'Asia/Ho_Chi_Minh'` nên màn Bàn báo lỗi React #418 khi tải trang (giờ cuối cùng vẫn đúng). Lỗi có từ trước Đợt 3, thấy khi kiểm mevo.vn 2026-12-29.

## Review Focus

1. Mẫu lưu từ bản cũ thiếu khối, có khối lạ, cỡ chữ lạ, hoặc là chuỗi rác → vẫn in được, đủ món và đủ tổng tiền (Task 3).
2. Đọc mẫu lỗi lúc đang in cho khách → in bằng mẫu gốc, không báo lỗi, không trễ (Task 4).
3. Lời cuối có ký tự `<`, `&`, xuống dòng → in đúng chữ đó, không vỡ trang (Task 3).
4. Tên quán cỡ Rất lớn và tên món dài → xuống dòng trong khổ 72mm, cột tiền không bị đẩy ra ngoài (Task 3, Task 6).
5. Bàn bỏ lúc 01:30 sáng của quán có ngày kinh doanh bắt đầu 05:00 → nằm ở ngày hôm trước (Task 1).

## Bản đồ file

| File | Trách nhiệm |
|---|---|
| `supabase/migrations/168_report_abandoned_tables.sql` | tạo: RPC báo cáo |
| `supabase/migrations/169_store_bill_templates.sql` | tạo: bảng, RLS, `save_bill_template` |
| `admin-web/app/admin/reports/abandoned-view.tsx` | tạo: tab "Bàn đã bỏ" |
| `admin-web/lib/bill-template.ts` | tạo: kiểu, mẫu gốc, làm sạch, đổi thứ tự |
| `admin-web/lib/print/load-bill-template.ts` | tạo: đọc mẫu, lỗi thì mẫu gốc |
| `admin-web/lib/actions/bill-template.ts` | tạo: lưu / về mẫu gốc |
| `admin-web/app/print/bill/bill-blocks.tsx` | tạo: từng khối của hoá đơn, tách từ `print-bill.tsx` |
| `admin-web/app/admin/settings/bill-template/page.tsx`, `template-editor.tsx` | tạo: trang chỉnh mẫu |

---

### Task 1: RPC bàn đã bỏ

**Files:** Create `supabase/migrations/168_report_abandoned_tables.sql`; Test `supabase/tests/168_report_abandoned_tables.test.mjs` (theo `117_sales_reports.test.mjs`).

**Interfaces:** `report_abandoned_tables(p_store_id uuid, p_from date, p_to date) → jsonb`
```
{ from, to, period_from, period_to,
  totals: { tables, items_qty, amount },
  rows: [{ session_id, closed_at, opened_at, table_label, customer_name, closed_by_name, items_qty, amount,
           orders: [{ created_at, created_by_name, order_source, amount,
                      items: [{ name, toppings: [text], quantity, amount, voided: bool, gift: bool }] }] }] }
```
Phiên `close_reason = 'staff_reset'`, `closed_at` trong `report_period_bounds`; đơn `payment_received_at IS NULL AND rejected_at IS NULL`; bỏ phiên không có món nào. `amount` của phiên và đơn = tổng `orders.total_amount`; `items_qty` không tính món đã bỏ. `customer_name` = tên gõ tay, không có thì tên trong đặt bàn. Mới bỏ nhất lên trước.

- [ ] **Step 1: Test đỏ:** bàn bỏ có 2 lượt (một đơn `cancelled` do bỏ bàn, một đơn `cooking`) → đủ hai lượt, tiền bằng tổng hai đơn; lượt bị từ chối và đơn đã thu không có mặt; món đã bỏ trước đó `voided: true`, không cộng số lượng; bàn trống không hiện; bàn đóng `paid` / `expired` không hiện; bỏ lúc 01:30 với ngày kinh doanh 05:00 → hôm trước; người bỏ không có tên → "Thu ngân", không có `@`; kỳ không có dữ liệu → `rows: []`, tổng 0; nhân viên phục vụ và quán khác → lỗi quyền.
- [ ] **Step 2: Chạy, thấy đỏ. Step 3: Viết. Step 4: Chạy, thấy xanh.** Commit `feat: báo cáo bàn đã bỏ (RPC)`.

### Task 2: Tab "Bàn đã bỏ" và Excel

**Files:** Create `app/admin/reports/abandoned-view.tsx`; Modify `lib/reports/tabs.ts`, `lib/reports/sales.ts`, `lib/actions/reports.ts`, `lib/reports/reports-xlsx.ts`, `app/admin/reports/reports-screen.tsx`, `report-format.ts`; Test cùng tên file + `report-views.test.tsx`.

**Interfaces:** `SalesTab` thêm `'abandoned'` (nhãn "Bàn đã bỏ", `finance: false`, đứng ngay sau `voids`); `SalesReport` thêm `{ tab: 'abandoned'; head; totals: { tables; itemsQty; amount }; rows: AbandonedRow[] }`.

- [ ] **Step 1: Test đỏ:** thu ngân thấy tab; đọc JSON thiếu trường không ném; ba thẻ "Bàn đã bỏ" / "Tiền không thu" / "Số món" có chip so kỳ trước (tăng là xấu, `inverse`); mỗi bàn một dòng bấm mở: giờ bỏ, bàn, khách, số món, tiền, người bỏ; mở ra từng lượt "Lượt #01 · 18:05 · Lan" kèm món, món đã bỏ gạch ngang; kỳ trống → `EmptyState`; Excel mỗi món một dòng, tổng tiền Excel bằng tổng trên trang.
- [ ] **Step 2: Chạy, thấy đỏ. Step 3: Viết** (dòng mở dùng `<details>`, chạy được trên điện thoại). **Step 4: Chạy `npx vitest run lib/reports app/admin/reports`, thấy xanh.** Commit `feat: tab Bàn đã bỏ trong Báo cáo`.

### Task 3: Hoá đơn vẽ theo mẫu

**Files:** Create `lib/bill-template.ts` (+ test), `app/print/bill/bill-blocks.tsx`, `e2e-local/bill-template.spec.ts`, `playwright.local.config.ts`, `e2e-local/fixtures/bill-goc/*.html`; Modify `app/print/bill/print-bill.tsx`, `print-bill.test.tsx`, `vitest.config.ts` (bỏ qua `e2e-local/**` như `e2e/**`).

**Interfaces:**
```ts
type BlockId = 'store_name' | 'address' | 'phone' | 'title' | 'printed_at' | 'core' | 'qr' | 'footer'
type BillSize = 'sm' | 'md' | 'lg' | 'xl'
type BillAlign = 'left' | 'center' | 'right' | 'spread'   // spread: chữ hai đầu, chỉ cho printed_at
type BillBlock = { id: BlockId; show: boolean; size: BillSize; bold: boolean; align: BillAlign; text?: string }
type BillTemplate = { version: 1; blocks: BillBlock[]; core: { table: { size; bold; showTime: boolean }; itemSize: BillSize; totalSize: BillSize } }
const DEFAULT_BILL_TEMPLATE: BillTemplate          // đúng thứ tự và cỡ đang in hôm nay
function parseBillTemplate(raw: unknown): BillTemplate   // không bao giờ ném
function moveBlock(t: BillTemplate, id: BlockId, toIndex: number): BillTemplate
```
`PrintBill` thêm prop `template?: BillTemplate` (mặc định mẫu gốc).

- [ ] **Step 1: Lưu bản gốc TRƯỚC khi sửa:** dùng mã hiện tại dựng HTML của 6 bill (thường, nhiều mâm, giảm giá, đã thu có tiền thối, có QR, in thử) vào `e2e-local/fixtures/bill-goc/`. Commit riêng.
- [ ] **Step 2: Test đỏ.** `parseBillTemplate`: `null`, chuỗi, mảng, `{}` → mẫu gốc; thiếu khối → bù ở đúng chỗ mẫu gốc; khối lạ, khối lặp → bỏ; cỡ / căn lạ → giá trị gốc; `store_name.show = false` và `core.show = false` → vẫn `true`; lời cuối 300 ký tự → cắt 120, toàn dấu cách → về câu gốc. `PrintBill`: mẫu nào cũng có đủ món, số món, tổng tiền; ẩn địa chỉ thì không còn dòng địa chỉ; `<b>` trong lời cuối in ra đúng chữ.
- [ ] **Step 3: Viết.** Giữ nguyên các chốt đang có: báo lỗi giảm giá sai, món đã bỏ không in, `testMode`.
- [ ] **Step 4: So ảnh:** `npx playwright test -c playwright.local.config.ts` mở HTML gốc và HTML mới với mẫu gốc ở cùng khổ 80mm, hai ảnh phải trùng từng điểm. Cấu hình này không có global-setup nên không chạm DB.
- [ ] **Step 5: Chạy toàn bộ `app/print`, thấy xanh.** Commit `feat: hoá đơn vẽ theo mẫu`.

### Task 4: Lưu mẫu và nối vào mọi đường in

**Files:** Create `supabase/migrations/169_store_bill_templates.sql`, `supabase/tests/169_store_bill_templates.test.mjs`, `lib/print/load-bill-template.ts` (+ test), `lib/actions/bill-template.ts` (+ test); Modify `app/print/bill/page.tsx`, `app/print/agent/[jobId]/page.tsx`, `app/print/test-slip/page.tsx`.

**Interfaces:**
- Bảng `store_bill_templates(store_id uuid PK → stores ON DELETE CASCADE, layout jsonb, updated_by uuid, updated_at)`; CHECK `jsonb_typeof(layout) = 'object'` và `pg_column_size(layout) < 8192`.
- `save_bill_template(p_store_id uuid, p_layout jsonb) → jsonb {ok}`; `p_layout` null → xoá dòng (về mẫu gốc).
- `loadBillTemplate(client, storeId): Promise<BillTemplate>` — lỗi hoặc quá 1,5 giây → mẫu gốc, ghi `console.error`.
- `saveBillTemplate(template: BillTemplate | null): Promise<{ok: true} | {ok: false; error}>` — làm sạch bằng `parseBillTemplate` trước khi ghi.

- [ ] **Step 1: Test đỏ:** SQL: chủ quán lưu / sửa / xoá được; quản lý, thu ngân, nhân viên, quán khác lưu → lỗi quyền; nhân viên đọc được mẫu quán mình, không đọc được quán khác; ghi thẳng vào bảng → từ chối; layout là mảng hoặc quá 8KB → lỗi. Web: đọc lỗi, đọc treo → mẫu gốc; trang in của phần mềm in dùng mẫu của `job.store_id`.
- [ ] **Step 2: Chạy, thấy đỏ. Step 3: Viết;** đọc mẫu song song với đọc bill, không nối tiếp. **Step 4: Chạy, thấy xanh.** Commit `feat: lưu mẫu hoá đơn theo quán`.

### Task 5: Trang "Mẫu hoá đơn"

**Files:** Create `app/admin/settings/bill-template/page.tsx`, `template-editor.tsx` (+ test); Modify `app/admin/settings/print-settings-section.tsx` (nút "Sửa mẫu hoá đơn").

**Interfaces:** Consumes Task 3, 4. Trang riêng, `requireAdminPageOrRedirect('owner')`.

```
Mẫu hoá đơn                              [Về mẫu gốc] [In thử] [Lưu]
┌ Các dòng ────────────────────────┐   ┌ Xem trước (80mm) ┐
│ ⠿ ↑ ↓  Tên quán     [Lớn ▾] B ≡  │   │   YÊN GARDEN      │
│ ⠿ ↑ ↓  Địa chỉ  👁  [Vừa ▾] B ≡  │   │  …                │
│ ⠿ ↑ ↓  Bàn, món, tổng tiền       │   │                   │
└──────────────────────────────────┘   └───────────────────┘
```

- [ ] **Step 1: Test đỏ:** tên quán và cụm món – tổng không có nút ẩn; nút lên của dòng đầu và nút xuống của dòng cuối khoá; đổi cỡ thấy ngay ở xem trước; "In thử" khoá khi chưa lưu; ô lời cuối đếm "n/120"; mỗi điều khiển có nhãn đọc được ("Đưa Địa chỉ lên").
- [ ] **Step 2: Chạy, thấy đỏ.**
- [ ] **Step 3: Viết.** Xem trước dùng thẳng `PrintBill` với `buildTestBill` (thêm món tặng, giảm giá, QR mẫu), `autoPrint={false}`. Kéo thả theo cách của `menu-client.tsx`; màn cảm ứng dùng nút lên / xuống. Chưa lưu mà rời trang: `beforeunload` và hỏi khi bấm liên kết. "Về mẫu gốc" hỏi lại bằng `ConfirmDialog`. In thử: chế độ trình duyệt mở `/print/test-slip`, chế độ phần mềm in gọi `enqueueTestPrint` của trạm Quầy.
- [ ] **Step 4: Chạy, thấy xanh.** Commit `feat: trang chỉnh mẫu hoá đơn`.

### Task 6: Kiểm cả đường, tài liệu

- [ ] **Step 1:** Sao lưu, áp 168 → 169 lên prod lúc Yên Garden chưa bán. So `report_abandoned_tables` của Yên Garden 25–28/12 với truy vấn đếm tay: 20, 22, 18, 16 bàn có món.
- [ ] **Step 2:** `admin-web/e2e/yg-dot-4.spec.ts` trên Bảo Lương: mở bàn, gọi 2 món, bỏ bàn → có trong tab với đủ món; đổi mẫu (ẩn địa chỉ, tên quán Rất lớn, lời cuối riêng) → trang in đúng mẫu ở khổ 80mm, không tràn ngang; về mẫu gốc. `afterAll` trả lại mẫu cũ của quán kể cả khi có bài đỏ.
- [ ] **Step 3:** `npx tsc --noEmit`, `npx eslint .`, `npx vitest run`, `npx next build`, các bộ e2e cũ.
- [ ] **Step 4:** `docs/testing/yg-chinh-sua/DOT-4.md` (có lượt xem giấy: bill mẫu gốc so với tờ hôm nay, một bill mẫu riêng), `TESTING.md`, một dòng `docs/decisions.md`, commit, dừng chờ PASS.
