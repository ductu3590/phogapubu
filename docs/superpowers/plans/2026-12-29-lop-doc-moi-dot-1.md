# Lớp đọc mới, Đợt 1 — kế hoạch làm

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [x]`) syntax.

**Goal:** POS và màn nhân viên nghe tín hiệu ngắn của cơ sở dữ liệu và chỉ tải lại phần vừa đổi, thay cho hỏi dày.
**Architecture:** Trigger ghi `store_changes` + `realtime.send` vào kênh riêng `quan:<store_id>`. Mỗi tab có MỘT bộ nghe (`lib/store-changes.ts`)
chia tin cho các màn đăng ký theo chủ đề. Bill đọc theo phiên qua `read_open_sessions`.
**Tech Stack:** Postgres 17, Supabase Realtime (broadcast, kênh riêng), Next 16, vitest, Docker.
**Spec:** `docs/superpowers/specs/2026-12-29-lop-doc-moi-design.md`

## Global Constraints
- CHỈ làm trong Docker. Không áp SQL lên máy chủ thật, không gộp main, không đẩy nhánh (bản xem trước Vercel nối vào dữ liệu thật) khi anh Tú chưa duyệt riêng.
- Migration từ số 170. File có `CREATE OR REPLACE` một RPC đang sống nằm riêng; vá bằng `pg_get_functiondef`, raise nếu mất neo.
- Hỏi định kỳ: 15 giây khi kênh nối, 3 giây khi mất (hỏng liên tiếp thì giãn dần tới 15 giây); gom tin 100ms; việc theo giờ 60 giây; tải đầy đủ 5 phút.
- Tiền, đơn, in phiếu không đổi. Báo tin hỏng thì đơn vẫn vào.
- Màn bếp + Mini App giữ `postgres_changes` (Đợt 2).

## Khác bản mẫu đã thử tải
- Thêm trigger cho `order_item_void_requests`, `reservation_tables`, `reservation_preorder_revisions`, `reservation_preorder_print_jobs`, `cash_book_entries`, `stores`.
- Chủ đề mới `don` (khoá = id đơn) cho đơn KHÔNG gắn phiên (trả trước, mang về, món đặt trước).
- Phiên đóng / mở mà có đặt bàn gắn vào thì báo thêm `dat_ban` (hàng đợi đặt bàn hiện `session_closed`).
- `print_jobs` chỉ báo khi dính `failed` / `expired`: phiếu in trôi chảy không làm POS đọc lại.
- UPDATE không đổi gì thì không báo.

## Review Focus
1. Đọc hỏng giữa chừng → phần đổi phải được tải lại, không mất (Task 3).
2. Trả lời cũ về sau trả lời mới → không ghi đè bill mới (Task 3).
3. Rời màn rồi vào lại ngay → kênh cùng tên không được ném lỗi (Task 3).
4. Web lên trước migration → màn vẫn chạy bằng cách tải đầy đủ 10 giây một lần (Task 3).
5. Cơ sở dữ liệu kẹt → không dội thêm lượt hỏi; POS báo mất kết nối (Task 3).

### Task 1: Migration 170 + 171
**Files:** `supabase/migrations/170_store_changes.sql`, `171_read_open_sessions.sql`; test `supabase/tests/race/08-store-changes.test.mjs`.
**Produces:** `pos_changes_since(p_store_id uuid, p_cursor jsonb) → {cursor, reload, changes?: [{i,t,k}]}`; `read_open_sessions(p_store_id uuid, p_session_ids uuid[])`;
`list_open_table_sessions` thành vỏ (dọn phiên hết hạn rồi gọi `read_open_sessions`).
- [x] Viết test: bill giống từng chữ trước / sau 171; chỉ trả phiên được hỏi; đơn chốt trễ không lọt; hai giao dịch không chờ nhau; quán khác / khách bị từ chối; một đơn nhiều món báo một lần; từng bảng báo đúng chủ đề; báo tin hỏng thì đơn vẫn vào
- [x] Chạy thấy đỏ → viết migration → xanh → cả bộ race xanh → commit

### Task 2: Bộ thử tải theo migration thật
**Files:** sửa `scripts/thu-tai/{dung-may,chay,kiem-dung}.sh`, xoá `lop-doc-moi.sql`; thêm `DEN=<số>` để dựng máy của cách A/B không có 170+.

### Task 3: `admin-web/lib/store-changes.ts`
**Produces:** `watchStoreChanges({client, storeId, topics, keyed?, load, onConnected?, everyMs?, loadOnStart?, debounceMs?, eventTarget?}) → {refresh(): Promise<void>, dispose()}`;
`load(keys: Partial<Record<ChangeTopic, string[]>> | null, stale: () => boolean) → Promise<boolean | void>` (null = tải đầy đủ; false / ném = hỏng).
- [x] Test theo Review Focus + nhịp hỏi + một kênh cho nhiều màn → đỏ → viết → xanh → commit

### Task 4: `admin-web/lib/open-sessions-watch.ts`
**Produces:** `mergeSessions(current, ids, rows)`; `watchOpenSessions({client, storeId, initial, onSessions, onError, onConnected?}) → {refresh, dispose}`. `readOpenSessions(client, storeId, ids?)`.
- [x] Test: gộp đúng thứ tự `opened_at`, phiên đóng biến mất, đổi tên bàn thì tải đầy đủ → đỏ → viết → xanh → commit

### Task 5: POS, Hoá đơn, Đặt bàn
`pos-client.tsx`, `use-service-requests.ts`, `use-cash-shift.ts`, `use-print-status.ts`, `use-floor-layout.ts`, `reservation-queue-watcher.ts`, `orders-realtime.tsx`, `reservations-client.tsx`; xoá `cashier-session-watcher.ts`.

### Task 6: Màn nhân viên
`tables-client.tsx`, `staff-order-client.tsx`, `staff-orders-client.tsx`, `staff-call-watcher.ts`. Test chặn: chỉ màn bếp và `realtime-watch.ts` còn `postgres_changes`.

### Task 7: Kiểm toàn bộ, chỉ trong Docker
- [x] admin-web test + tsc + eslint + build; race; PGlite; `kiem-dung.sh`
- [x] Chạy web thật nối Supabase Docker, kiểm bằng trình duyệt: POS + 3 màn nhân viên, đếm lượt gọi, ngắt kênh, mất máy chủ
- [x] Thử tải lại B và C (240MB, đông gấp đôi) bằng mã SQL thật
- [x] Checklist `docs/testing/lop-doc-moi/DOT-1.md`, `TESTING.md`, `docs/decisions.md`; xoá máy thử của mình (Docker đang dùng chung với Căng tin → không tắt)
