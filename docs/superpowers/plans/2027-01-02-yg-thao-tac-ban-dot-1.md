# Thao tác bàn Đợt 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Bấm ô có hình rồi bấm bàn trên sơ đồ để chuyển / thêm / nhập bàn; đổi bàn cho khách đặt chưa đến; bàn mới vào đúng dãy.

**Architecture:** Một trạng thái `TableAction` duy nhất trong `pos-client.tsx`; luật "bàn nào chọn được, hậu quả là gì" nằm ở hàm thuần `lib/table-action.ts`. Bàn đích mất hiệu lực là giá trị suy ra lúc vẽ, không dùng effect. Chỉ một RPC mới (mig 175).

**Tech Stack:** Next 16, React 19, Tailwind 4, vitest, PGlite, Postgres (Supabase).

**Spec:** docs/superpowers/specs/2027-01-02-yg-thao-tac-ban-va-mang-ve-design.md

## Global Constraints
- Chữ giao diện tiếng Việt; tiền chỉ lấy số máy chủ trả. Server action trả `{ok,error}`.
- RPC chỉ `authenticated` gọi được; khoá đặt bàn theo id tăng dần, rồi bàn theo id tăng dần.
- Không áp gì lên production. Giữ đúng cả quán trả trước lẫn trả sau.

## Review Focus
- Máy khác mở bàn đích đúng lúc đang chọn → báo, không gửi (Task 2).
- Bấm đúp nút xác nhận → chỉ gửi một lần (Task 4).
- Một bàn có hai khách đặt trong ngày → đổi đúng người (Task 2, 3).
- Hai thu ngân cùng đổi một cặp đặt bàn → không kẹt khoá, không mất bàn (Task 5).
- Mâm nhiều bàn: bấm bàn nào của mâm đích cũng là cả mâm (Task 2).

### Task 1: Bàn mới đúng dãy
**Files:** Modify `admin-web/lib/table-layout.ts`, `lib/floor-canvas.ts`; Test cùng tên `.test.ts`
**Produces:** `layoutTables(tables, opts?: { rows?: number; newAreaBelow?: boolean })`; `LayoutTable.area_id?: string | null`
- [ ] Test: dãy ngang, dãy dọc YG (S35→[5,4], S16→[3,5], N12→[2,5]), thêm liền hai bàn, gặp khu khác, khu mới, hết 200 hàng, bàn đã xếp không dời → đỏ → viết → xanh → commit

### Task 2: Luật chọn bàn
**Files:** Create `admin-web/lib/table-action.ts` + test
**Produces:** `TableAction { kind, sourceId, fromTableId, target }`, `actionView(action, data)` (nguồn, bàn hợp lệ → id đích, bàn đích, chữ hiển thị, cảnh báo, `problem`)
- [ ] Test từng kind + mất hiệu lực + nhiều khách một bàn → viết → commit

### Task 3: Ô bấm và cột phải
**Files:** Create `app/admin/pos/table-actions.tsx`, `table-action-panel.tsx` + test; Modify `bill-panel.tsx`, `reservation-detail.tsx`, `grid-tile.tsx`, `floor-grid.tsx`
- [ ] Test render → viết → thay test cũ của MoveTableControl → commit

### Task 4: Nối vào POS
**Files:** Modify `pos-client.tsx`, `lib/actions/reservations.ts` + test (`swapReservationTables(a, b)`)
- [ ] Viết, tsc, eslint, vitest → commit

### Task 5: Mig 175
**Files:** Create `supabase/migrations/175_swap_reservation_tables.sql`, `supabase/tests/175_swap_reservation_tables.test.mjs`, `supabase/tests/race/10-swap-reservations.test.mjs`
- [ ] Test PGlite đỏ → viết → xanh → race → commit

### Task 6: Kiểm thật và bàn giao
- [ ] `scripts/verify.d/*.sh`, chạy tay trong Docker ở 1920 / 1280 / 375, một reviewer mới đọc cả nhánh, `docs/testing/thao-tac-ban/DOT-1.md`, `TESTING.md`, `docs/decisions.md` → commit
