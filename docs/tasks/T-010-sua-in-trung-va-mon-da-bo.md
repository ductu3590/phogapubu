---
id: T-010
title: Sửa sau review T-008/T-009 — in trùng phiếu điều chỉnh, khách thấy món quán đã bỏ
agent: orchestrator
status: in_progress
depends_on: []
paths:
  - supabase/migrations/154_*.sql
  - supabase/migrations/155_*.sql
  - supabase/tests/153_*.test.mjs
  - admin-web/app/admin/pos/pos-client.tsx
---
## Mục tiêu
Hai MUST-FIX của lượt review T-008/T-009.

## Bối cảnh
1. Hai máy (hoặc bấm hai lần) cùng in một bản món thì ra hai phiếu: server chỉ chặn trùng phiếu gốc, không chặn trùng phiếu điều chỉnh.
2. Mini App vẽ mọi đơn `get_customer_reservation_preorders` trả về, kể cả đơn quán đã bỏ → khách thấy món cũ "đã chốt".

## Tiêu chí chấp nhận
- [x] Mig 154: mỗi phiên bản tối đa một phiếu gốc / điều chỉnh; in lại có lý do vẫn được
- [x] Mig 155: đơn bị bỏ riêng không trả cho khách; đơn huỷ theo cả đặt bàn giữ như cũ (không cần deploy Mini App)
- [x] POS bỏ qua lượt bấm in thứ hai khi lượt đầu chưa xong
- [x] Test PGlite cho cả hai migration
- [ ] Đạt "Thế nào là xong" ở `docs/WORKFLOW.md`
