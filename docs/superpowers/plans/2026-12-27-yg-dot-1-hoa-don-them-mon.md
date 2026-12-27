# Yên Garden Đợt 1: Hoá đơn và thêm món — Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thu ngân Yên Garden thêm món kèm phiếu bếp bằng một nút, bỏ món bằng lý do bấm sẵn, xem hoá đơn đã gộp món trùng và tìm được món, biết ai gọi lượt nào.

**Architecture:** DB chỉ thêm (2 hàm mới + 1 trường trong `list_open_table_sessions`), nên web cũ vẫn chạy. Gộp món là hàm thuần lúc hiển thị, dữ liệu vẫn theo lượt. In phiếu bếp riêng là một tuỳ chọn của yêu cầu in sẵn có, dùng chung cho cả hai chế độ in.

**Tech Stack:** Next.js 16, React 19, Tailwind 4, vitest (node, `renderToStaticMarkup`, không có DOM), PostgreSQL/Supabase, PGlite + `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-27-yen-garden-chinh-sua-sau-cai-dat-design.md`, mục 4.1, 4.4, 4.6, 4.7, 6, 7.

## Global Constraints

- Mọi chữ người dùng thấy bằng tiếng Việt; comment tiếng Việt cho logic khó.
- Trước khi viết code web: đọc hướng dẫn liên quan trong `admin-web/node_modules/next/dist/docs/`.
- Tổng tiền luôn lấy của server. Không sửa `collect_table_bill`, `close_table_session_core`, `pos_void_order_item`, `pos_add_manual_items`.
- Migration mới: 156, 157. Vá hàm sống bằng `pg_get_functiondef` + `replace` + `EXECUTE`, neo theo bản đang chạy trên prod, sai số lần khớp thì `RAISE`. Không sửa migration cũ.
- Hàm nội bộ `REVOKE … FROM PUBLIC, anon, authenticated`; RPC cho người dùng chỉ `GRANT` cho `authenticated`.
- Server action trả `{ok, error}`, không ném.
- Không bao giờ hiện email làm tên người. Đọc tên lỗi thì dùng nhãn cũ, không chặn phiếu.
- Bill khách không in lý do. Phiếu in lại luôn có chữ "IN LẠI".
- Chế độ đặt bàn (`preorder`) của `ManualOrderSheet` giữ một nút lưu như nay. Quán Bảo Lương và nhánh trả trước giữ hành vi.
- Ngoài đợt này: nút "Bỏ & in phiếu huỷ", tên khách, ghi chú bàn, Sơ đồ theo làn.
- Làm trong git worktree riêng, nhánh `feat/yg-dot-1`, tách từ `main`. Thư mục gốc đang có phiên khác sửa (gỡ harness, khung đặt bàn): không đụng, không commit hộ. Khung đặt bàn vào `main` trước thì gộp `main` vào nhánh rồi mới làm Task 3.
- Harness đang được gỡ: lúc làm Task 7, cách kiểm toàn bộ lấy theo `CLAUDE.md` hiện hành, không theo lệnh ghi ở Step 1 nếu hai bên khác nhau.
- Commit `feat:` / `fix:` / `chore:`, không thêm dòng ghi công. Không push, không đưa lên production khi anh Tú chưa bảo.

## Review Focus

1. Mạng rớt sau khi server đã lưu món, thu ngân bấm lại bằng nút kia → không thêm món lần hai, phiếu bếp vẫn ra (Task 4).
2. In lại một lượt mà mọi món đã bị bỏ → báo "Đơn không còn món để in", không ra tờ trắng (Task 3).
3. Cùng tên món nhưng giá khác nhau giữa hai lượt (vừa bật giảm giá) → hai dòng riêng, thành tiền đúng (Task 6).
4. Web mới gặp DB cũ hoặc tài khoản đã xoá, thiếu `created_by_name` → nhãn cũ, không hiện "undefined" hay "null" (Task 2).
5. Bỏ một lượt trong dòng gộp → lượt đó tách thành dòng gạch, phần còn lại vẫn gộp, tiền giảm đúng (Task 6).

## Bản đồ file

| File | Trách nhiệm |
|---|---|
| `supabase/migrations/156_order_caller_name.sql` | tạo: tên hiển thị của người vận hành + RPC tên người gọi một đơn |
| `supabase/migrations/157_open_sessions_created_by_name.sql` | tạo: vá `list_open_table_sessions` |
| `admin-web/lib/order-caller.ts` | tạo: nhãn người gọi, một nguồn chữ cho POS và phiếu |
| `admin-web/lib/print/order-slip-view.ts` | tạo: đánh dấu phiếu in lại |
| `admin-web/app/print/print-failed.tsx` | tạo: trang phiếu lỗi, báo cả khi nằm trong iframe ẩn |
| `admin-web/lib/order-draft.ts` | tạo: gộp món khi chọn, mã chống trùng của giỏ |
| `admin-web/app/admin/pos/void-reason-dialog.tsx` | tạo: hộp chọn lý do bỏ / tặng |
| `admin-web/lib/bill-lines.ts` | tạo: gộp dòng, lọc, tính tiền dòng |
| `admin-web/app/admin/pos/bill-lines.tsx` | tạo: danh sách món dùng chung cho tab Hoá đơn và màn Thanh toán (chuyển `ItemRow` từ `bill-panel.tsx` sang) |

Test web: `cd admin-web && npx vitest run <file>`. Test SQL, từ thư mục gốc:
`PGLITE_MODULE="$PWD/admin-web/node_modules/@electric-sql/pglite/dist/index.js" node --test supabase/tests/<file>`.

---

### Task 1: Tên người gọi trong DB

**Files:**
- Create: `supabase/migrations/156_order_caller_name.sql`, `supabase/migrations/157_open_sessions_created_by_name.sql`
- Create: `supabase/tests/prod-defs/157/list_open_table_sessions.sql` (chép nguyên văn `pg_get_functiondef('public.list_open_table_sessions(uuid)'::regprocedure)` từ prod)
- Test: `supabase/tests/156_order_caller_name.test.mjs`

**Interfaces:**
- Produces: `operator_display_name(p_user_id uuid) RETURNS text` (nội bộ); `get_order_caller_name(p_order_id uuid) RETURNS text` (cho `authenticated`); mỗi phần tử của `orders` và `rejected_orders` trong `list_open_table_sessions` có thêm `created_by_name: text | null`.

- [ ] **Step 1: Viết test** (dựng bảng tối thiểu như `153_pos_reservation_preorder.test.mjs`; `expire_stale_table_sessions`, `store_workflow_snapshot`, `is_store_scoped_operator` là hàm giả)

  | Test | Kỳ vọng |
  |---|---|
  | `display_name = '  Lan '` | `'Lan'` |
  | `display_name` null, lần lượt 4 vai của quán | `'Chủ quán'`, `'Quản lý'`, `'Thu ngân'`, `'Nhân viên phục vụ'` |
  | `display_name = 'a@b.vn'`, vai `store_staff` | `'Nhân viên phục vụ'` |
  | người dùng không có trong `mevo_operators`, hoặc null | `null` |
  | tài khoản đã khoá (`is_active = false`) | vẫn ra tên |
  | `get_order_caller_name`: nhân viên cùng quán | `'Lan'` |
  | `get_order_caller_name`: người quán khác, hoặc đơn không tồn tại | lỗi `Không có quyền` |
  | `get_order_caller_name`: đơn khách quét QR (`created_by` null) | `null` |
  | sau 157: đơn thường và đơn bị từ chối | đều có `created_by_name`; các trường khác giống hệt kết quả trước khi vá |
  | chạy 157 lần hai | lỗi, hàm không đổi |
  | vai `authenticated` gọi `operator_display_name` | `permission denied` |

- [ ] **Step 2: Chạy test, phải FAIL** vì chưa có file migration.
- [ ] **Step 3: Viết 156.** Cả hai hàm `STABLE SECURITY DEFINER SET search_path TO 'public'`. Tên = `display_name` đã cắt khoảng trắng nếu không rỗng và không chứa `@`; còn lại lấy tên vai trò theo bảng trên, `mevo_superadmin` là `'MEVO'`. `get_order_caller_name` kiểm `is_store_scoped_operator(orders.store_id)`.
- [ ] **Step 4: Viết 157** theo mẫu mig 128. Neo duy nhất `'order_source', o.order_source,` phải khớp **đúng 2 lần** (đơn thường + đơn bị từ chối); thay cả hai bằng chính nó cộng `'created_by_name', public.operator_display_name(o.created_by),`. Đã có `created_by_name` thì `RAISE`. Cuối file `NOTIFY pgrst, 'reload schema';`.
- [ ] **Step 5: Chạy test, phải PASS.** Chạy thêm `108_*.test.mjs` và `103b_*.test.mjs`, vẫn PASS.
- [ ] **Step 6: Commit** `feat: DB trả tên người gọi từng lượt món (mig 156-157)`. CHƯA áp prod, việc đó ở Task 7.

### Task 2: Hiện tên người gọi ở POS

**Files:**
- Create: `admin-web/lib/order-caller.ts`, `admin-web/lib/order-caller.test.ts`
- Modify: `admin-web/lib/actions/table-session.ts` (`SessionOrderRow` thêm `created_by_name?: string | null`), `admin-web/app/admin/pos/bill-panel.tsx` (tab Lượt gọi mới, tab Lịch sử), `admin-web/app/admin/pos/work-queue.tsx:175`
- Test: thêm vào `admin-web/app/admin/pos/order-rejection-ui.test.tsx`

**Interfaces:**
- Consumes: `created_by_name` (Task 1).
- Produces: `orderCallerLabel(source: string, name: string | null | undefined, customerLabel?: string): string`, mặc định `customerLabel = 'QR khách tại bàn'`.

- [ ] **Step 1: Viết test**

```ts
expect(orderCallerLabel('staff', 'Lan')).toBe('NV: Lan')
expect(orderCallerLabel('pos', 'Hùng')).toBe('Thu ngân: Hùng')
for (const none of [null, undefined, '  ']) {
  expect(orderCallerLabel('staff', none)).toBe('NV đặt hộ')
  expect(orderCallerLabel('pos', none)).toBe('Thu ngân ghi tay')
}
expect(orderCallerLabel('reservation_preorder', 'Lan')).toBe('Đặt trước')
expect(orderCallerLabel('customer_zalo', null)).toBe('QR khách tại bàn')
expect(orderCallerLabel('customer_zalo', null, 'Khách tự gọi')).toBe('Khách tự gọi')
```

  Trong `order-rejection-ui.test.tsx`: thẻ Việc cần xử lý của đơn `staff` có `created_by_name: 'Lan'` chứa `NV: Lan`, không chứa `NV đặt hộ`; bỏ trường đó đi thì chứa `NV đặt hộ`, không chứa `undefined`.
- [ ] **Step 2: Chạy, phải FAIL.**
- [ ] **Step 3: Viết hàm và thay chữ ở hai thẻ chờ duyệt.** Nhãn có tên thì bỏ class `uppercase`, giữ nguyên chữ hoa thường của tên. Tab Lịch sử: có tên thì `Lan · Lượt #03 · 19:20 · 4 món`, không có thì như hiện nay; áp cả cho lượt bị từ chối.
- [ ] **Step 4: Chạy lại cùng mọi test trong `app/admin/pos`, phải PASS.**
- [ ] **Step 5: Commit** `feat: POS hiện tên nhân viên gọi món`

### Task 3: Phiếu bếp riêng, chữ IN LẠI, tên người gọi trên phiếu

**Files:**
- Create: `admin-web/lib/print/order-slip-view.ts`, `admin-web/app/print/print-failed.tsx`
- Modify: `admin-web/lib/print/print-request.ts`, `print-plan.ts`, `load-order-slip.ts`, `print-in-place.ts` (cùng thư mục), `admin-web/lib/actions/print-jobs.ts`, `admin-web/lib/pos-browser-reads.ts:117`, `admin-web/app/print/order/page.tsx`, `admin-web/app/print/order/print-order.tsx`, `admin-web/app/print/agent/[jobId]/page.tsx`
- Test: các file `*.test.ts(x)` cạnh từng file trên; tạo mới `admin-web/lib/print/print-in-place.test.ts`, `admin-web/lib/print/order-slip-view.test.ts`

**Interfaces:**
- Consumes: `get_order_caller_name` (Task 1), `orderCallerLabel` (Task 2).
- Produces: `PrintRequest` loại `order` thêm `slip?: 'kitchen'`; `planOrderJobs` nhận thêm `kitchenOnly?: boolean`; `OrderSlip` thêm `callerName?: string | null`; `asReprint(slip: OrderSlip): OrderSlip`; `PrintOrder({ slip, kitchenOnly = false })`; `PrintFailed({ message }: { message: string })`; `frameFailed(frame: Pick<HTMLIFrameElement, 'contentDocument'>): boolean`.

- [ ] **Step 1: Viết test**

```ts
// print-request.test.ts — thay bài "reprint không đổi URL trình duyệt" cho loại order; loại bill vẫn không đổi URL
expect(browserPrintUrl({ kind: 'order', orderId: 'o1', slip: 'kitchen' })).toBe('/print/order?id=o1&slip=kitchen')
expect(browserPrintUrl({ kind: 'order', orderId: 'o1', reprint: true })).toBe('/print/order?id=o1&reprint=1')
expect(browserPrintUrl({ kind: 'order', orderId: 'o1', slip: 'kitchen', reprint: true })).toBe('/print/order?id=o1&slip=kitchen&reprint=1')
// print-plan.test.ts — khoá chống trùng của phiếu bếp giữ nguyên
const jobs = planOrderJobs({ ...base, kitchenOnly: true, items: [{ key: 'a', stationId: 'bep' }] })
expect(jobs.map((j) => [j.kind, j.dedupeKey])).toEqual([['kitchen_ticket', 'order:o1:kitchen:bep']])
// print-order.test.tsx
const html = renderToStaticMarkup(<PrintOrder kitchenOnly slip={{ ...slip, orderSource: 'pos', callerName: 'Hùng' }} />)
expect(html.split('<div class="lien">')).toHaveLength(2) // đúng một liên
expect(html).toContain('Thu ngân: Hùng')
expect(html).not.toContain('Khách tự gọi')
expect(renderToStaticMarkup(<PrintOrder slip={asReprint(slip)} />)).toContain('PHIẾU BẾP · IN LẠI')
expect(asReprint({ ...slip, preorderPrintKind: 'adjustment' }).preorderPrintKind).toBe('adjustment')
expect(frameFailed({ contentDocument: null })).toBe(true)
```

  `load-order-slip.test.ts`: RPC tên trả `'Lan'` → `callerName: 'Lan'`; RPC tên lỗi → phiếu vẫn `ok: true`, `callerName: null`. `print-jobs.test.ts`: yêu cầu có `slip: 'kitchen'` chỉ xếp `kitchen_ticket` và lưu `slip` trong `ref.request`; `slip` giá trị lạ thì bỏ qua và ra đủ 2 loại phiếu như cũ. Test của `readPrintStatus`: `slip: 'kitchen'` đi qua `parsePrintRequest` không mất.
- [ ] **Step 2: Chạy, phải FAIL.**
- [ ] **Step 3: Sửa phần yêu cầu và xếp hàng.** Khoá chống trùng không đổi nên không phải sửa mig 131. `KitchenSlip` dùng `orderCallerLabel(slip.orderSource, slip.callerName, 'Khách tự gọi')`; phiếu đặt trước có `preorderRevision` giữ nhãn cũ. Trang agent thay đoạn tự gắn `reprint` bằng `asReprint`.
- [ ] **Step 4: Sửa trang in trình duyệt.** Đọc `slip` và `reprint` từ địa chỉ; hết món thì `PrintFailed` với `Đơn không còn món để in`; mọi lỗi khác của trang cũng qua `PrintFailed`. Thành phần này hiện chữ đỏ và gọi `window.alert(message)` khi nằm trong iframe (mẫu có sẵn ở `print-bill.tsx`). `printInPlace`: lúc `load`, kiểm `frameFailed` TRƯỚC khi chạm `contentWindow`; hỏng thì gỡ khung và báo `Không tải được phiếu in. Kiểm tra mạng rồi bấm In lại.`
- [ ] **Step 5: Chạy `npx vitest run lib/print lib/actions/print-jobs.test.ts app/print app/admin/pos`, phải PASS.**
- [ ] **Step 6: Commit** `feat: in riêng phiếu bếp, phiếu in lại có chữ IN LẠI, phiếu ghi tên người gọi`

### Task 4: Hai nút ở hộp thêm món, gộp món khi chọn

**Files:**
- Create: `admin-web/lib/order-draft.ts`, `admin-web/lib/order-draft.test.ts`
- Modify: `admin-web/app/admin/pos/manual-order-sheet.tsx`, `admin-web/app/admin/pos/print-actions.ts`, `admin-web/app/admin/pos/pos-client.tsx` (`onPrintOrder`, `onWalkIn`, `onAddManualItems`, hai chỗ gọi `ManualOrderSheet` không có `preorder`)
- Modify: `admin-web/e2e/pos-so-do.spec.ts:441` (tên nút cũ → `Thêm, không in`)
- Test: `manual-order-sheet.test.tsx`, `print-actions.test.ts`, `free-merge-panel.test.tsx`

**Interfaces:**
- Consumes: `PrintRequest.slip` (Task 3), `normalizeTableSearch` từ `lib/pos-floor-grid.ts`.
- Produces:
  - `mergeDraftLine(lines: PreorderDraftLine[], added: PreorderDraftLine, maxQuantity?: number): PreorderDraftLine[]`
  - `createCartRequest(newId?: () => string): { id(): string; changed(): void }`
  - `ManualOrderSheet.onSubmit(items: PosManualItem[], clientRequestId: string, print: boolean): Promise<boolean>`
  - `printAddedItems(orderId: string, printDocument: (req: PrintRequest) => Promise<PrintResult>): Promise<string | null>` (câu lỗi hoặc null, không ném)
  - `reprintRequest(order: { id: string; order_source: string }): PrintRequest`

- [ ] **Step 1: Viết test**

  `mergeDraftLine`: cùng `menu_item_id`, `variant_id`, ghi chú (rỗng = null) và cùng tập topping dù khác thứ tự → một dòng, cộng số lượng, giữ `lineId` và vị trí cũ, lấy `unitPrice` mới. Khác bất kỳ thứ nào trong đó → thêm dòng ở cuối. Có `maxQuantity = 99`: 98 + 3 → 99.

```ts
const cart = createCartRequest(() => `id-${++n}`)
expect(cart.id()).toBe('id-1')
expect(cart.id()).toBe('id-1')   // gửi lại sau mất mạng, kể cả bằng nút kia: cùng mã
cart.changed()
expect(cart.id()).toBe('id-2')   // giỏ đổi mới đổi mã
expect(reprintRequest({ id: 'o1', order_source: 'pos' })).toEqual({ kind: 'order', orderId: 'o1', slip: 'kitchen', reprint: true })
expect(reprintRequest({ id: 'o1', order_source: 'staff' })).toEqual({ kind: 'order', orderId: 'o1', reprint: true })
```

  `printAddedItems`: gọi in đúng `{ kind: 'order', orderId, slip: 'kitchen' }`; in trả lỗi hoặc ném → trả câu lỗi, không ném. Hộp (sửa bài đặc tả cũ): có cả `Thêm, không in` và `Thêm &amp; in phiếu bếp`, cả hai khoá khi giỏ trống; không còn `không báo bếp`, `không gửi thông báo bếp`. Chế độ `preorder` không có hai nút này.
- [ ] **Step 2: Chạy, phải FAIL.**
- [ ] **Step 3: Sửa hộp.** `addSimple` và `ItemOptions.onAdd` đều qua `mergeDraftLine` (chế độ `preorder` truyền 99). Ô tìm món so bằng `normalizeTableSearch` hai vế. Mô tả: `Món thêm thẳng vào bill. Chọn có in phiếu bếp hay không ở nút bên dưới.` Hai nút cùng hàng, "Thêm & in phiếu bếp" là nút chính, bên phải; màn hẹp hơn `sm` thì xếp dọc. Đang gửi: cả hai khoá, nút vừa bấm quay vòng. Dòng nháp hiện topping ở mọi chế độ.
- [ ] **Step 4: Nối POS.** Lưu được thì luôn đóng hộp, trả `true` kể cả khi in lỗi. In rồi mới `reload()`, không để tải lại làm chậm phiếu. Câu báo:
  - không in: toast `Đã thêm món`
  - có in: toast `Đã thêm món. Không thấy phiếu ra thì bấm In lại ở tab Lịch sử`
  - in lỗi: `reportActionError('Đã thêm món nhưng chưa tạo được phiếu bếp: <lỗi>. Bấm In lại ở tab Lịch sử.')`

  `onPrintOrder(orderId)` tìm đơn trong `sessions` rồi in theo `reprintRequest`.
- [ ] **Step 5: Chạy lại, phải PASS.**
- [ ] **Step 6: Commit** `feat: hộp thêm món có hai nút không in / in phiếu bếp, món trùng tự cộng dồn`

### Task 5: Hộp lý do bỏ / tặng món, bill không in lý do

**Files:**
- Create: `admin-web/app/admin/pos/void-reason-dialog.tsx`, `void-reason-dialog.test.tsx` (cùng thư mục)
- Modify: `admin-web/lib/pos-bill-history.ts`, `admin-web/app/admin/pos/bill-panel.tsx` (`dieuChinh`, `QtyDialog`, `PaymentView`), `pos-client.tsx` (`onVoidOrderItem`), `admin-web/lib/actions/pos-order.ts` (`voidOrderItem`), `admin-web/app/print/bill/print-bill.tsx`
- Test: thêm vào `print-bill.test.tsx`, `lib/pos-bill-history.test.ts`

**Interfaces:**
- Produces: `VOID_REASONS`, `GIFT_REASONS: readonly string[]`; `resolveReason(choice: string | null, note: string): string | null`; `VoidReasonDialog({ item, type, busy, onClose, onSubmit })` với `onSubmit: (reason: string) => Promise<boolean>`; `onVoidOrderItem: (id: string, type: 'cancelled' | 'gift', reason: string) => Promise<boolean>`; `onAdjust: (item: SessionOrderItem, type: 'cancelled' | 'gift') => void`.

- [ ] **Step 1: Viết test**

```ts
expect(VOID_REASONS).toEqual(['Hết đồ', 'Khách đổi ý', 'Khách gọi nhầm', 'Nhân viên bấm nhầm', 'Lâu quá, khách không đợi'])
expect(GIFT_REASONS).toEqual(['Khách quen', 'Món ra chậm', 'Món lỗi', 'Sinh nhật'])
expect(resolveReason(null, '')).toBeNull()
expect(resolveReason('Hết đồ', '')).toBe('Hết đồ')
expect(resolveReason('Lý do khác', '  ')).toBeNull()
expect(resolveReason('Lý do khác', ' khách dị ứng ')).toBe('khách dị ứng')
// print-bill.test.tsx — sửa bài mig 098, giữ dữ liệu mẫu có lý do
expect(html).toContain('1 × BỎ')
expect(html).toContain('2 × TẶNG')
expect(html).toContain('Bia hơi (Cốc): 6 → 4')
for (const lyDo of ['Bếp báo hết món', 'Khách quen', 'Nhân viên bấm nhầm']) expect(html).not.toContain(lyDo)
```

  Hộp: mới mở có `Bỏ món: Lạc rang ×1`, đủ lý do và `Lý do khác…`, nút `Bỏ món` khoá, chưa có ô gõ. Loại tặng: `Tặng món: Lạc rang ×1`, lý do tặng, nút `Tặng món`.
- [ ] **Step 2: Chạy, phải FAIL.**
- [ ] **Step 3: Viết hộp** bằng `Dialog` sẵn có, lý do là nút bấm cao tối thiểu 44px với `aria-pressed`. "Lý do khác…" mở ô gõ tối đa 200 ký tự, tự đặt con trỏ. Lưu xong mới đóng; lỗi thì giữ hộp và lý do đã chọn.
- [ ] **Step 4: Thay `confirm()` / `prompt()` trong `dieuChinh`** ở cả tab Hoá đơn và màn Thanh toán. `voidOrderItem` nhận `reason: string`, trống thì trả `Cần chọn lý do`. `QtyDialog` đổi mô tả thành `Bớt hẳn món thì dùng Bỏ món. Lý do được ghi lại để xem trong báo cáo.`
- [ ] **Step 5: Bỏ lý do khỏi `print-bill.tsx`**, cả dòng Bỏ / Tặng lẫn "Điều chỉnh số lượng". Không đổi gì khác trên bill.
- [ ] **Step 6: Chạy lại, phải PASS. Commit** `feat: bỏ và tặng món bằng lý do bấm sẵn, bill khách không in lý do`

### Task 6: Gộp món trùng và ô tìm trong hoá đơn

**Files:**
- Create: `admin-web/lib/bill-lines.ts`, `admin-web/lib/bill-lines.test.ts`, `admin-web/app/admin/pos/bill-lines.tsx`, `admin-web/app/admin/pos/bill-lines.test.tsx`
- Modify: `admin-web/app/admin/pos/bill-panel.tsx` (tab Hoá đơn, `PaymentView`; bỏ `ItemRow` và `lineAmount` tại chỗ)

**Interfaces:**
- Consumes: `onAdjust`, `onQty`, `onRestore` (Task 5), `created_by_name` (Task 2), `normalizeTableSearch`.
- Produces:

```ts
export type BillLot = { item: SessionOrderItem; order: SessionOrderRow; session: OpenTableSession }
export type BillLine = { key: string; sessionId: string; name: string; toppings: string[]; quantity: number; amount: number; lots: BillLot[] }
export function lineAmount(item: SessionOrderItem): number
export function groupBillLines(rows: { s: OpenTableSession; o: SessionOrderRow }[]): BillLine[]
export function filterBillLines(lines: BillLine[], query: string): BillLine[]
```

  `BillLines({ lines, busy, labelOf, showSession, onAdjust, onQty, onRestore })`, `labelOf: (lot: BillLot) => string` cho chữ `Lượt #01 · 18:05 · Lan`.

- [ ] **Step 1: Viết test hàm thuần**
  - Bia hơi x2 (lượt 1) + x3 (lượt 3), giá 15.000 → một dòng, `quantity 5`, `amount 75000`, 2 lots đúng thứ tự gọi.
  - Khác giá, hoặc khác topping → dòng riêng. Cùng topping khác thứ tự → một dòng.
  - Món đã bỏ / đã tặng → mỗi món một dòng, `amount 0`. Bỏ lượt 3 của ví dụ đầu → dòng gộp còn x2, 30.000, cùng `key`; lượt bị bỏ đứng dòng riêng.
  - Hai mâm cùng gọi Bia hơi → hai dòng, xếp hết mâm trước rồi tới mâm sau.
  - Thứ tự theo lần gọi đầu tiên. Tổng `amount` các dòng = tổng `lineAmount` mọi món đầu vào.
  - Tìm `ga` ra "Gà nướng", `da` ra "Trà đá"; chữ tìm chỉ có khoảng trắng → trả đủ.
- [ ] **Step 2: Viết test giao diện.** Dòng gộp có `x5`, `75.000đ`, nút mở `aria-expanded="false"`, không có menu "Điều chỉnh"; dòng một lượt có menu "Điều chỉnh Lạc rang" như nay. Tab Hoá đơn có ô `Tìm món đã gọi…`. Đơn đặt trước có trong `preorders` → tab Hoá đơn vẫn có nút `In 2 liên`.
- [ ] **Step 3: Chạy, phải FAIL.**
- [ ] **Step 4: Viết hàm thuần**, khoá gộp = mâm + tên + đơn giá + topping đã sắp thứ tự; món bỏ / tặng dùng `item.id` làm khoá.
- [ ] **Step 5: Viết `BillLines` và thay hai danh sách cũ.** Bấm dòng gộp mở các lượt, mỗi lượt có menu ⋮ và lịch sử sửa số lượng của nó. Nhiều mâm: tên mâm đứng đầu từng nhóm. Đơn đặt trước: một dòng `Món đặt trước · <giờ>` kèm nút in ở trên danh sách. Số trên tab `Hoá đơn (N)` và đầu màn Thanh toán là số dòng sau khi gộp.
- [ ] **Step 6: Nối ô tìm** (chỉ ở tab Hoá đơn). Đang lọc: `Đang hiện n/m món`; không khớp: `Không có món nào khớp từ khoá này.` Tổng tiền không đổi theo lọc. Mở bàn khác tự xoá chữ tìm vì `PosBillPanel` đã có `key` theo phiên.
- [ ] **Step 7: Chạy `npx vitest run app/admin/pos lib/bill-lines.test.ts`, phải PASS. Commit** `feat: hoá đơn POS gộp món trùng và tìm món đã gọi`

### Task 7: Kiểm toàn bộ và bàn giao cho anh Tú test

**Files:**
- Create: `docs/testing/yg-chinh-sua/DOT-1.md`
- Modify: `TESTING.md` (một dòng link), `docs/decisions.md` (một dòng: bill không in lý do; gộp món chỉ lúc hiển thị)

- [ ] **Step 1: Chạy** `python scripts/verify.py` ở thư mục gốc. Phải xanh, nợ cũ không tăng.
- [ ] **Step 2: Áp 156 rồi 157 lên prod** nguyên văn file, qua Supabase MCP, ngoài giờ quán đông khách. Trước đó so lại `pg_get_functiondef` của prod với bản đã lưu ở Task 1; khác thì dừng. Sau đó kiểm: web đang chạy vẫn mở được POS, đơn `staff` có `created_by_name`, vai `anon` không gọi được `get_order_caller_name`.
- [ ] **Step 3: Mở server admin-web tại máy** và tự thử trên **Bảo Lương** (quán test, không dùng Yên Garden): đủ hai nút, bỏ và tặng món, dòng gộp, ô tìm, in lại. Xem bản in của phiếu bếp và bill. Chụp POS ở 1920×1080 và 1366×768. Dọn bàn test sau khi thử.
- [ ] **Step 4: Viết `DOT-1.md`**: từng bước bấm + kết quả mong đợi cho 4.1, 4.4, 4.6, 4.7, thêm bài rút mạng rồi bấm lại nút kia, và bài đối chiếu bill trước / sau.
- [ ] **Step 5: Commit** `docs: checklist Đợt 1 Yên Garden`. Dừng, gửi anh Tú link và tên bài cần test, chờ PASS. Đưa lên mevo.vn chỉ khi anh Tú bảo.
