#!/usr/bin/env bash
# Diễn tập đưa mig 170–171 lên máy thật, trên máy thử "f" (tự dựng, tự xoá):  bash scripts/thu-tai/dien-tap-len-that.sh
# Máy f = đúng những migration máy thật đang có (tới 169; 168–169 lấy từ nhánh Đợt 4). Áp trong lúc 4 người đang gửi đơn,
# mỗi tệp gửi nguyên văn thành MỘT câu lệnh như Supabase MCP, rồi gỡ ra, rồi áp lại.
set -uo pipefail
H="$(cd "$(dirname "$0")" && pwd)"; G="$(git -C "$H" rev-parse --show-toplevel)"; export MSYS_NO_PATHCONV=1
[[ -s "$G/supabase/quay-lui/170-171.sql" ]] || { echo "không thấy tệp gỡ ở $G"; exit 1; }
DEN=167 RAM_MB=1000 CPU=2 IOPS=500 BPS=11404800 bash "$H/dung-may.sh" f >/dev/null || exit 1   # cỡ Micro
s() { docker exec -i -e PGPASSWORD=thu-tai-noi-bo mevo-tai-f-db psql -h 127.0.0.1 -U "${U:-postgres}" -d postgres -v ON_ERROR_STOP=1 -Atq "$@"; }
D4="${D4:-origin/feat/yg-dot-4}"
for n in 168_report_abandoned_tables 169_store_bill_templates; do s -c "$(git -C "$G" show "$D4:supabase/migrations/$n.sql")" >/dev/null || { echo "HỎNG $n"; exit 1; }; done
U=supabase_admin s < "$H/du-lieu.sql" >/dev/null || exit 1
Q=10000000-0000-0000-0000-000000000001; NG=20000000-0000-0000-0000-000000000001
vai() { echo "select set_config('request.jwt.claims','{\"sub\":\"$NG\",\"role\":\"authenticated\"}',false), set_config('request.jwt.claim.sub','$NG',false) \g /dev/null
set role authenticated;"; }
hong=0; kiem() { if [[ "$2" == "$3" ]]; then echo "ĐẠT   $1"; else echo "HỎNG  $1 (được: ${2:0:300} | cần: $3)"; hong=1; fi; }
ap() { [[ -s "$1" ]] || { echo "HỎNG thiếu tệp $1"; hong=1; return; }; local t0=$(date +%s%N) o; o=$(s -c "$(cat "$1")" 2>&1 >/dev/null) || { echo "HỎNG $1: $o"; hong=1; }; echo "      $(basename "$1"): $(( ($(date +%s%N)-t0)/1000000 ))ms ${o:0:300}"; }
xem() { s -F ' | ' < "$G/supabase/quay-lui/170-171-kiem.sql" | cut -d'|' -f1-7 | tr -d ' '; }
ham() { s -c "select md5(pg_get_functiondef('list_open_table_sessions(uuid)'::regprocedure) || coalesce((select string_agg(a::text, ',' order by a::text) from pg_proc p, unnest(p.proacl) a where p.oid='list_open_table_sessions(uuid)'::regprocedure),''))"; }
bill() { (vai; echo "select md5(list_open_table_sessions('$Q')::text);") | s; }
T="$(mktemp -d)"; for m in 170_store_changes 171_read_open_sessions; do git -C "$G" show "HEAD:supabase/migrations/$m.sql" > "$T/$m.sql"; done
tr -d '\r' < "$G/supabase/quay-lui/170-171.sql" > "$T/go.sql"

kiem "1. trước khi áp: chưa có gì của lớp đọc mới" "$(xem)" "0|0|f|f|f|t|t"
H0=$(ham); B0=$(bill)
MON=$(s -c "select jsonb_agg(jsonb_build_object('menu_item_id',id,'quantity',1)) from (select id from menu_items where store_id='$Q' limit 3) m")
gui() { for i in $(seq 1 150); do echo "select staff_create_order((select id from tables where store_id='$Q' order by table_number offset $((30+$1*3)) limit 1),'$MON','cash',gen_random_uuid()) \g /dev/null
select pg_sleep(0.03) \g /dev/null"; done; }
n0=$(s -c "select count(*) from orders")
for k in 1 2 3 4; do (vai; gui $k) | docker exec -i -e PGPASSWORD=thu-tai-noi-bo mevo-tai-f-db psql -h 127.0.0.1 -U postgres -d postgres -Atq 2> "$T/loi$k" & done
sleep 1; echo "select 1" > "$T/lenh-rong.sql"; ap "$T/lenh-rong.sql"; echo "      áp trong lúc 4 người đang gửi đơn:"
ap "$T/170_store_changes.sql"; ap "$T/171_read_open_sessions.sql"
giua=$(s -c "select count(*) from orders"); wait
kiem "2. sau khi áp: đủ 21 trigger, luật nghe, hai hàm mới" "$(xem)" "21|1|t|t|t|t|t"
echo "      đơn vào trước khi áp xong: $((giua-n0)); tổng: $(( $(s -c "select count(*) from orders") - n0 ))/600"
kiem "3. không đơn nào bị rơi" "$(( $(s -c "select count(*) from orders") - n0 )) đơn, $(cat "$T"/loi* | grep -c ERROR) lỗi" "600 đơn, 0 lỗi"
B1=$(bill)
echo "      gỡ ra:"; ap "$T/go.sql"
kiem "4. gỡ xong: sạch như trước khi áp" "$(xem)" "0|0|f|f|f|t|t"
kiem "5. hàm đọc bill cũ trở lại giống từng chữ, cả quyền gọi" "$(ham)" "$H0"
kiem "6. bill đọc ra trước và sau khi gỡ giống nhau" "$(bill)" "$B1"
kiem "7. gỡ xong vẫn gọi món được" "$( (vai; echo "select (staff_create_order((select id from tables where store_id='$Q' order by table_number offset 50 limit 1),'$MON','cash',gen_random_uuid())->>'order_id') is not null;") | s)" t
echo "      áp lại:"; ap "$T/170_store_changes.sql"; ap "$T/171_read_open_sessions.sql"
kiem "8. áp lại được sau khi gỡ" "$(xem)" "21|1|t|t|t|t|t"
echo "      đầy đủ: $(s -F ' | ' < "$G/supabase/quay-lui/170-171-kiem.sql")"
rm -rf "$T"; [[ -n "${GIU:-}" ]] || bash "$H/dung-may.sh" f xoa >/dev/null 2>&1
exit $hong
