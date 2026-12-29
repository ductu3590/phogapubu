# Yên Garden Đợt 3: Nhân viên xin huỷ món, phiếu huỷ — Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nhân viên xin huỷ món từ điện thoại, thu ngân duyệt ở POS, tiền chỉ đổi khi đã duyệt; mọi lần bỏ món hoặc giảm số lượng in được phiếu huỷ mang vào bếp.

**Architecture:** Yêu cầu nằm ở bảng riêng, ghi chỉ qua RPC. POS và màn nhân viên đọc yêu cầu ngay trong `list_open_table_sessions` (trường `void_request` của từng món), nên KHÔNG thêm vòng hỏi hay kênh nghe nào; RPC chạm `table_sessions.last_activity_at` để tín hiệu trực tiếp sẵn có đánh thức các màn. Duyệt gọi lại hai RPC bỏ món / sửa số lượng đang chạy. Phiếu huỷ là loại in mới, số liệu đọc từ DB.

**Tech Stack:** Next.js 16, React 19, Tailwind 4, vitest (node, `renderToStaticMarkup`), PostgreSQL/Supabase, PGlite + `node --test`, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-27-yen-garden-chinh-sua-sau-cai-dat-design.md`, mục 4.5, 4.4 (nút in huỷ), 6, 7.

## Global Constraints

- Mọi chữ người dùng thấy bằng tiếng Việt; comment tiếng Việt cho logic khó. Đọc hướng dẫn liên quan trong `admin-web/node_modules/next/dist/docs/` trước khi viết code web.
- Nhân viên không tự bỏ món được ở bất kỳ đường nào. Người duyệt: `is_store_pos_operator` (thu ngân, quản lý, chủ quán). Người xin: `is_store_scoped_operator` và không phải superadmin.
- Mỗi món tối đa một yêu cầu `pending`. Lý do bắt buộc, ≤ 200 ký tự.
- Không sửa `collect_table_bill`, `close_table_session_core`, `pos_void_order_item`, `pos_set_order_item_quantity`.
- Thứ tự khoá, mọi RPC mới: **món → yêu cầu → phiên → đơn** (hai RPC sẵn có khoá món → phiên → đơn). Khoá phiên trước món là deadlock.
- Migration 165, 166, 167 (đã giữ chỗ với phiên "Tối ưu Mevo cho Yên Garden", phiên đó dùng từ 170). Vá hàm sống bằng `pg_get_functiondef` + `replace` + `EXECUTE`, neo theo bản đang chạy trên prod, sai số lần khớp thì `RAISE`. DB phải chạy được với web cũ.
- RPC mới `REVOKE … FROM PUBLIC, anon, authenticated`, rồi chỉ `GRANT EXECUTE` cho `authenticated`. Bảng mới bật RLS, `REVOKE ALL FROM anon, authenticated`, chỉ `GRANT SELECT` cho `authenticated`.
- Server action trả `{ok, error}`, không ném. Lỗi hiện ngay trong hộp đang mở.
- Không thêm `setInterval`, không thêm bảng vào Realtime, không sửa `lib/realtime-watch.ts`, `lib/service-request-queue.ts`, `lib/staff-call-watcher.ts`, `lib/cashier-session-watcher.ts`. `lib/pos-browser-reads.ts` chỉ thêm một nhánh ở `parsePrintRequest`. Phiên kia đang sửa vùng này.
- Thử trên Bảo Lương. Test đua cần Docker: hỏi anh Tú trước khi bật, xong tắt. Báo phiên kia trước khi chạy e2e.
- Commit `feat:` / `fix:` / `chore:`, không dòng ghi công, không kèm `.claude/settings.json`.

## Quyết định thêm khi lập kế hoạch

1. Lượt CHƯA duyệt không có nút xin huỷ: thu ngân từ chối cả lượt ở "Lượt gọi" như nay. Cho huỷ từng món ở đây có thể để lại một lượt rỗng chặn đóng bàn.
2. Thu ngân tự bỏ món đang có yêu cầu chờ thì yêu cầu tính là đã duyệt; tặng món đó thì tính là không duyệt. Khôi phục món sau đó không làm yêu cầu cũ sống lại.
3. Màn nhân viên giữ chữ "Không được duyệt" ở món tới khi xin lại hoặc bàn đóng.
4. Phiếu huỷ in lại được từ băng phiếu lỗi (chế độ phần mềm in). In bằng trình duyệt mà không ra giấy: không có nút in lại riêng ở đợt này.

## Review Focus

1. Hai thu ngân cùng bấm Duyệt → món chỉ bị bỏ một lần, người sau thấy "Yêu cầu này đã được xử lý" (Task 1).
2. Duyệt đúng lúc máy khác đang thu tiền, hoặc máy khác bỏ chính món đó → không deadlock, không bỏ món trên bill đã thu (Task 1, Task 6).
3. Xin huỷ 3 trên dòng 5, thu ngân đã giảm còn 2 trước khi duyệt → "Món đã thay đổi, xem lại bill", món giữ nguyên 2 (Task 1).
4. Duyệt xong nhưng in lỗi → món đã huỷ, câu báo nói rõ là chỉ thiếu phiếu (Task 5).
5. Bỏ món, khôi phục, bỏ lại → phiếu huỷ lần hai vẫn ra, không bị khoá chống trùng nuốt (Task 3).

## Bản đồ file

| File | Trách nhiệm |
|---|---|
| `supabase/migrations/165_item_void_requests.sql` | tạo: bảng, RLS, trigger, `request_item_void`, `decide_item_void` |
| `supabase/migrations/166_open_sessions_void_request.sql` | tạo: vá `list_open_table_sessions` |
| `supabase/migrations/167_void_slip.sql` | tạo: nới `print_jobs_kind_check`, `get_void_slip` |
| `admin-web/lib/void-request.ts` | tạo: kiểu + hàm thuần (món nào xin được, nhãn, đếm) |
| `admin-web/lib/actions/void-requests.ts` | tạo: hai server action |
| `admin-web/components/reason-picker.tsx` | tạo: hàng nút lý do, tách từ `void-reason-dialog.tsx` |
| `admin-web/app/staff/tables/void-request-form.tsx` | tạo: chọn số lượng + lý do trong ngăn kéo nhân viên |
| `admin-web/app/print/void/page.tsx`, `void-slip.tsx`, `admin-web/lib/print/load-void-slip.ts` | tạo: phiếu huỷ |

Test web: `cd admin-web && npx vitest run <file>`. Test SQL từ gốc worktree:
`PGLITE_MODULE="$PWD/admin-web/node_modules/@electric-sql/pglite/dist/index.js" node --test supabase/tests/<file>`.

---

### Task 1: Yêu cầu huỷ món trong DB

**Files:**
- Create: `supabase/migrations/165_item_void_requests.sql`, `166_open_sessions_void_request.sql`
- Create: `supabase/tests/prod-defs/166/list_open_table_sessions.sql` (nguyên văn `pg_get_functiondef` từ prod)
- Test: `supabase/tests/165_item_void_requests.test.mjs` (dựng DB giả theo `159_session_customer_info.test.mjs`)

**Interfaces:**
- Bảng `order_item_void_requests(id, store_id, order_id, order_item_id → order_items ON DELETE CASCADE, quantity int CHECK > 0, reason text, requested_by uuid, requested_at, status CHECK IN ('pending','approved','rejected') DEFAULT 'pending', decided_by, decided_at)`; chỉ mục duy nhất `(order_item_id) WHERE status = 'pending'`; policy SELECT `is_store_scoped_operator(store_id)`. Phiên đọc qua đơn, không lưu lại (đơn có thể dời sang mâm khác).
- `request_item_void(p_order_item_id uuid, p_quantity int, p_reason text) → jsonb {ok, request_id, already}`. Đã có yêu cầu chờ → `already: true`, không tạo thêm.
- `decide_item_void(p_request_id uuid, p_approve boolean) → jsonb {ok, order_item_id, change_id}`; `change_id` là dòng `order_item_quantity_changes` vừa sinh khi huỷ một phần, null khi huỷ cả dòng.
- Trigger `AFTER UPDATE OF void_type ON order_items WHEN (OLD.void_type IS NULL AND NEW.void_type IS NOT NULL)`: yêu cầu `pending` của món → `approved` nếu `cancelled`, `rejected` nếu `gift`; `decided_by = auth.uid()`.
- Mỗi món trong `orders[].items[]` có thêm `void_request`: `{id, quantity, reason, status, requested_at, requested_by_name}` của yêu cầu mới nhất có `status IN ('pending','rejected')` và không có yêu cầu `approved` nào mới hơn; món đã bỏ / tặng → null. Tên qua `operator_display_name`.

- [ ] **Step 1: Viết test đỏ**

```js
// Tên test → điều phải đúng
'nhân viên xin huỷ: tiền và số lượng chưa đổi, danh sách phiên có void_request pending kèm tên người xin'
'xin lần hai khi đang chờ → already true, vẫn một dòng pending'
'duyệt cả dòng → void_type cancelled, void_reason = lý do xin, tổng đơn giảm đúng, change_id null'
'duyệt 2 trên 5 → số lượng còn 3, có dòng order_item_quantity_changes 5→3 với đúng lý do, change_id khác null'
'không duyệt → món giữ nguyên, status rejected, danh sách trả rejected; xin lại được'
'duyệt lần hai → lỗi "Yêu cầu này đã được xử lý"'
'số lượng đã giảm dưới số xin → lỗi "Món đã thay đổi, xem lại bill", món giữ nguyên'
'đơn đã thu / đã huỷ / món đã bỏ / lượt chưa duyệt → request_item_void báo lỗi, không tạo dòng'
'nhân viên phục vụ gọi decide_item_void → lỗi quyền; nhân viên quán khác gọi request_item_void → lỗi quyền'
'thu ngân tự bỏ món đang xin → approved; tặng → rejected; khôi phục → void_request null'
'authenticated INSERT / UPDATE thẳng vào bảng → bị từ chối; anon SELECT → bị từ chối'
'chạy 166 hai lần → lần hai RAISE, hàm không bị vá chồng'
```

- [ ] **Step 2: Chạy, thấy đỏ** — `node --test supabase/tests/165_item_void_requests.test.mjs` → FAIL vì chưa có migration.
- [ ] **Step 3: Viết 165.** `request_item_void`: khoá món → phiên → đơn; "chưa duyệt" tính đúng như đoạn đếm `v_pending` của `close_table_session_core` (gồm chính sách từng kênh); số lượng 1..số hiện có. `decide_item_void`: đọc yêu cầu không khoá để biết món, khoá món, khoá yêu cầu, kiểm quyền, kiểm `status`; xin đủ số hiện có → `pos_void_order_item(món, 'cancelled', lý do)`, ít hơn → `pos_set_order_item_quantity(món, còn lại, lý do)`. Cả hai RPC kết thúc bằng `UPDATE table_sessions SET last_activity_at = now()`.
- [ ] **Step 4: Viết 166.** Neo `'qty_changes', COALESCE((` ở khối `orders` (khối `rejected_orders` có cùng đoạn: chỉ vá lần xuất hiện đầu, kiểm tổng số lần đúng bằng 2).
- [ ] **Step 5: Chạy lại test, thấy xanh.** Commit `feat: bảng và RPC xin huỷ món`.

### Task 2: Hàm thuần và server action

**Files:**
- Create: `admin-web/lib/void-request.ts`, `admin-web/lib/void-request.test.ts`, `admin-web/lib/actions/void-requests.ts`, `admin-web/lib/actions/void-requests.test.ts`, `admin-web/components/reason-picker.tsx`
- Modify: `admin-web/lib/actions/table-session.ts` (kiểu `SessionOrderItem.void_request?`), `admin-web/app/admin/pos/void-reason-dialog.tsx` (dùng `ReasonPicker`)

**Interfaces:**
- `type VoidRequest = { id: string; quantity: number; reason: string; status: 'pending' | 'rejected'; requested_at: string; requested_by_name: string | null }`
- `pendingVoid(item: SessionOrderItem): VoidRequest | null` — null cả khi DB cũ không trả trường.
- `canRequestVoid(order: SessionOrderRow, item: SessionOrderItem): boolean`
- `pendingVoidCount(sessions: OpenTableSession[]): number`
- `requestItemVoid(orderItemId: string, quantity: number, reason: string): Promise<{ok: true} | {ok: false; error: string}>`
- `decideItemVoid(requestId: string, approve: boolean): Promise<{ok: true; orderItemId: string; changeId: string | null} | {ok: false; error: string}>`
- `<ReasonPicker reasons choice note locked onChoose onNote />`

- [ ] **Step 1: Test đỏ** cho `canRequestVoid` (false khi: đã thu, `cancelled`, `needs_pos_confirmation`, món có `void_type`, đang có yêu cầu chờ; true khi yêu cầu cũ bị từ chối), `pendingVoid` (món thiếu trường → null), và action (lý do trống → "Cần chọn lý do", số lượng 0 hoặc lẻ → lỗi, không gọi RPC; lỗi RPC trả nguyên câu; mất mạng → `BILL_EDIT_CONNECTION_ERROR`).
- [ ] **Step 2: Chạy, thấy đỏ.**
- [ ] **Step 3: Viết.** Action dùng `createClient()` (cần `auth.uid()`); `requestItemVoid` qua `requireOperator`, `decideItemVoid` qua `requirePosOperatorStoreId`.
- [ ] **Step 4: Chạy test + `void-reason-dialog.test.tsx` cũ, thấy xanh.** Commit `feat: server action xin và duyệt huỷ món`.

### Task 3: Phiếu huỷ món

**Files:**
- Create: `supabase/migrations/167_void_slip.sql`, `supabase/tests/167_void_slip.test.mjs`
- Create: `admin-web/lib/print/load-void-slip.ts` (+ test), `admin-web/app/print/void/page.tsx`, `admin-web/app/print/void/void-slip.tsx` (+ test)
- Modify: `admin-web/lib/print/print-request.ts`, `print-plan.ts`, `admin-web/lib/actions/print-jobs.ts`, `admin-web/app/print/agent/[jobId]/page.tsx`, `admin-web/lib/pos-browser-reads.ts` (`parsePrintRequest`), cùng các file test của chúng

**Interfaces:**
- `get_void_slip(p_order_item_id uuid, p_change_id uuid DEFAULT NULL) → jsonb {store_id, event_key, table_label, item_name, toppings: text[], quantity, reason, requested_by_name, decided_by_name, at, menu_item_id}`; quyền `is_store_pos_operator`. `change_id` null: món phải đang `cancelled`, `quantity` = số lượng dòng, `event_key` = `item:<id>:<epoch của voided_at>`. Có `change_id`: phải thuộc món đó và là lần giảm, `quantity` = cũ − mới, `event_key` = `change:<change_id>`. `requested_by_name` lấy từ yêu cầu `approved` có `decided_at` trùng thời điểm giao dịch đó, không có thì null. Bàn: `bills_report_table_label`.
- `PrintRequest` thêm `{ kind: 'void_slip'; orderItemId: string; changeId: string | null }`; có trong `AGENT_KINDS`; URL `/print/void?item=…&change=…` (`&reprint=1` khi in lại).
- `PlannedJob.kind` thêm `'void_slip'`; `planVoidJob(request, stationId, label, eventKey, reprintToken): PlannedJob` với `dedupeKey = 'void:' + eventKey`.
- `print_jobs_kind_check` thêm `'void_slip'`.

- [ ] **Step 1: Test SQL đỏ:** cả dòng, một phần, món chưa bỏ → lỗi, lần tăng số lượng → lỗi, `change_id` của món khác → lỗi, thu ngân quán khác → lỗi, bỏ → khôi phục → bỏ lại cho hai `event_key` khác nhau, `INSERT print_jobs kind='void_slip'` được.
- [ ] **Step 2: Test web đỏ:** phiếu có "HUỶ MÓN", tên bàn, "Lạc rang ×1", topping, lý do, "Người xin: Lan" (không có người xin thì không có dòng này), "Người duyệt: …", giờ, có "IN LẠI" khi in lại, KHÔNG có tiền; URL trình duyệt đúng; phần mềm in xếp đúng một phiếu ra trạm của món, món chưa gán trạm ra Bếp mặc định; nhân viên phục vụ gọi `enqueuePrint` → từ chối.
- [ ] **Step 3: Viết,** dùng lại `SlipStyles`; tra trạm của món: tách đoạn đang có trong `enqueuePrint` thành một hàm dùng chung cho hai loại phiếu.
- [ ] **Step 4: Chạy toàn bộ `lib/print`, `app/print`, `lib/actions/print-jobs.test.ts`, thấy xanh.** Commit `feat: phiếu huỷ món`.

### Task 4: Màn Bàn của nhân viên

**Files:**
- Create: `admin-web/app/staff/tables/void-request-form.tsx`
- Modify: `admin-web/app/staff/tables/tables-client.tsx`
- Test: `admin-web/app/staff/tables/tables-client.test.ts`, `void-request-form.test.tsx`

**Interfaces:** Consumes Task 2. `Sheet` thêm `{ kind: 'void'; session; order; item }`.

Bố cục một lượt trong thẻ bàn (thay dòng chữ nối bằng dấu phẩy):

```
18:05 · Đã nhận
Bia hơi ×5                         Xin huỷ
Lạc rang ×1            Đang xin huỷ ×1
Nem chua ×1  (gạch ngang)          Đã huỷ
```

- [ ] **Step 1: Test đỏ:** món xin được có nút "Xin huỷ" cao tối thiểu 44px; đang chờ → "Đang xin huỷ ×n", không còn nút; bị từ chối → "Không được duyệt" và nút "Xin lại"; món `cancelled` gạch ngang + "Đã huỷ"; món tặng ghi "Tặng"; lượt chưa duyệt, lượt đã thu, bàn hết hạn không có nút. Form: số lượng mặc định cả dòng, chỉ hiện bộ chỉnh khi dòng > 1, chưa chọn lý do thì nút Gửi khoá.
- [ ] **Step 2: Chạy, thấy đỏ.**
- [ ] **Step 3: Viết.** Form dùng `ReasonPicker` với `VOID_REASONS`, nút "Gửi xin huỷ"; đang gửi thì không đóng được ngăn kéo; lỗi hiện trong ngăn kéo và giữ lựa chọn; xong thì đóng và tải lại danh sách như `finish()`.
- [ ] **Step 4: Chạy, thấy xanh.** Commit `feat: nhân viên xin huỷ món ở màn Bàn`.

### Task 5: POS duyệt và in phiếu huỷ

**Files:**
- Modify: `admin-web/lib/pos-work-queue.ts`, `admin-web/app/admin/pos/work-queue.tsx`, `pos-client.tsx`, `bill-lines.tsx`, `bill-panel.tsx`, `void-reason-dialog.tsx`, `print-actions.ts`, `admin-web/lib/actions/pos-order.ts`
- Test: `lib/pos-work-queue.test.ts`, `bill-lines.test.tsx`, `void-reason-dialog.test.tsx`, `bill-edit-dialogs.test.tsx`, `print-actions.test.ts`, `lib/actions/pos-order.test.ts`

**Interfaces:**
- `WorkItem` thêm `{ kind: 'void'; key; filter: 'orders'; tone: 'critical'; since; sessionId; orderId; itemId; requestId }`; hạng ngay sau `order`; chỉ phiên `open`.
- `WorkQueueHandlers.onDecideVoid(requestId: string, approve: boolean, print: boolean)`
- `decideAndPrint(requestId, print, { decideItemVoid, printDocument }) → {ok: false; error} | {ok: true; printError: string | null}`, theo mẫu `confirmAndPrint`.
- `setOrderItemQuantity` khi thành công trả thêm `changeId: string | null`: đọc dòng `order_item_quantity_changes` mới nhất của món do chính người đăng nhập tạo và có đúng `new_quantity`; đọc lỗi → null, không làm hỏng lần lưu.

- [ ] **Step 1: Test đỏ:** hàng việc có đúng một thẻ cho mỗi yêu cầu chờ, không có thẻ cho `rejected`, đếm vào "Lượt món"; thẻ có bàn, "Bia hơi ×2 / 5", lý do, tên nhân viên, giờ và ba nút **Duyệt & in phiếu huỷ** / **Duyệt** / **Không duyệt**; dòng món trong bill có nhãn "Đang xin huỷ ×2" cả khi nằm trong dòng gộp đang đóng; hộp Bỏ món có "Bỏ & in phiếu huỷ", hộp Tặng thì không; hộp Số lượng có "Lưu & in phiếu huỷ" chỉ khi số mới nhỏ hơn số cũ; `decideAndPrint` duyệt lỗi → không in, in lỗi → `ok: true` kèm `printError`.
- [ ] **Step 2: Chạy, thấy đỏ.**
- [ ] **Step 3: Viết.** Chuông: thêm id yêu cầu chờ vào tập `dangCho` sẵn có của `pos-client.tsx`. Màn Thanh toán: còn yêu cầu chờ thì hiện `Banner` vàng "Còn N món đang xin huỷ", nút thu vẫn bấm được. In lỗi: "Đã huỷ món nhưng chưa in được phiếu huỷ: <lỗi>. Nhớ báo bếp." Không duyệt không cần hỏi lại.
- [ ] **Step 4: Chạy `npx vitest run app/admin/pos lib`, thấy xanh.** Commit `feat: POS duyệt xin huỷ món và in phiếu huỷ`.

### Task 6: Kiểm cả đường, tài liệu

**Files:**
- Create: `admin-web/e2e/yg-dot-3.spec.ts`, `docs/testing/yg-chinh-sua/DOT-3.md`
- Modify: `supabase/tests/race/` (kịch bản mới), `TESTING.md`, `docs/decisions.md`

- [ ] **Step 1: Test đua** (sau khi anh Tú cho bật Docker): hai người cùng duyệt; duyệt đúng lúc `collect_table_bill`; duyệt đúng lúc máy khác `pos_void_order_item` chính món đó; xin huỷ đúng lúc duyệt. Mỗi kịch bản 20 vòng: không deadlock, tổng bill khớp dòng món, không món nào bị bỏ sau khi đã thu.
- [ ] **Step 2: Sao lưu, áp 165 → 166 → 167 lên prod** lúc Yên Garden chưa bán, sau khi so lại định nghĩa đang chạy; kiểm web cũ trên mevo.vn vẫn mở được POS.
- [ ] **Step 3: e2e Bảo Lương:** nhân viên xin (màn 390px) → POS có thẻ + chuông → duyệt một phần → màn nhân viên đổi trong 6 giây; không duyệt → "Không được duyệt"; bỏ món & in ra đúng trang phiếu huỷ. Dọn qua `cleanup()`.
- [ ] **Step 4:** `npx tsc --noEmit`, `npx eslint .`, `npx vitest run`, `npx next build`, bốn bộ e2e cũ + `goi-nhan-vien`.
- [ ] **Step 5:** Viết `DOT-3.md` cho anh Tú (gồm một lượt xem giấy phiếu huỷ), một dòng `docs/decisions.md`, commit, dừng chờ PASS.
