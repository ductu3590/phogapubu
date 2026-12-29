#!/usr/bin/env bash
# Kiểm ĐỘ ĐÚNG của lớp đọc mới trên máy thử "d" (tự dựng, tự xoá):  bash scripts/thu-tai/kiem-dung.sh
set -uo pipefail
export MSYS_NO_PATHCONV=1; H="$(cd "$(dirname "$0")" && pwd)"; bash "$H/dung-may.sh" d >/dev/null 2>&1
s() { docker exec -i -e PGPASSWORD=thu-tai-noi-bo mevo-tai-d-db psql -h 127.0.0.1 -U "${U:-postgres}" -d postgres -v ON_ERROR_STOP=1 -Atq "$@"; }
U=supabase_admin s < "$H/du-lieu.sql" >/dev/null; s < "$H/lop-doc-moi.sql" >/dev/null || { echo "HỎNG: nạp SQL"; exit 1; }
Q=10000000-0000-0000-0000-000000000001; NG=20000000-0000-0000-0000-000000000001; LA=20000000-0000-0000-0000-000000000009
s >/dev/null <<SQL
insert into auth.users(id,aud,role,email) values ('$LA','authenticated','authenticated','la@thu.test');
insert into mevo_operators(user_id,store_id,role,is_active) values ('$LA','10000000-0000-0000-0000-000000000002','store_owner',true);
SQL
vai() { echo "select set_config('request.jwt.claims','{\"sub\":\"$1\",\"role\":\"authenticated\"}',false), set_config('request.jwt.claim.sub','$1',false) \g /dev/null
set role authenticated;"; }
hong=0; kiem() { if [[ "$2" == "$3" ]]; then echo "ĐẠT   $1"; else echo "HỎNG  $1 (được: ${2:0:200} | cần: $3)"; hong=1; fi; }
tick() { (vai "$NG"; echo "select pos_changes_since('$Q', $1);") | s; }

kiem "1. bill đọc kiểu mới giống từng chữ bản cũ" "$( (vai $NG; echo "select (list_open_table_sessions('$Q') = read_open_sessions('$Q')) and jsonb_array_length(read_open_sessions('$Q')) = 24;") | s)" t
P=$(s -c "select id from table_sessions where status='open' and store_id='$Q' order by id limit 1"); P2=$(s -c "select id from table_sessions where status='open' and store_id='$Q' order by id offset 1 limit 1")
kiem "2. chỉ trả đúng phiên được hỏi" "$( (vai $NG; echo "select string_agg(x->>'session_id',',') from jsonb_array_elements(read_open_sessions('$Q', array['$P']::uuid[])) x;") | s)" "$P"

# Đơn ghi TRƯỚC, chốt SAU: giao dịch A đổi phiên P rồi ngủ; B đổi P2 và chốt ngay; hỏi ở giữa; A chốt; hỏi lại phải thấy P.
C0=$(tick null | sed 's/.*"cursor": \({[^}]*}\).*/\1/')
(echo "begin; update table_sessions set note='a' where id='$P'; select pg_sleep(4); commit;" | s >/dev/null) & sleep 1
t0=$(date +%s%N); s -c "update table_sessions set note='b' where id='$P2'"; ms=$(( ($(date +%s%N)-t0)/1000000 ))
G=$(tick "'$C0'"); C1=$(echo "$G" | sed 's/.*"cursor": \({[^}]*}\).*/\1/'); wait; G2=$(tick "'$C1'")
kiem "3. giữa chừng thấy phiên đã chốt, chưa thấy phiên đang dở" "$(grep -c "$P2" <<<"$G")$(grep -c "$P" <<<"$G")" 10
kiem "4. đơn chốt trễ KHÔNG bị lọt ở lượt hỏi sau" "$(grep -c "$P" <<<"$G2")" 1
kiem "5. hai giao dịch cùng quán không chờ nhau (dưới 2 giây, đo ${ms}ms)" "$((ms<2000))" 1

kiem "6. người quán khác không hỏi được" "$( (vai $LA; echo "select pos_changes_since('$Q');") | s 2>&1 | grep -c 'Không có quyền')" 1
kiem "7. người quán khác không đọc được bill" "$( (vai $LA; echo "select read_open_sessions('$Q');") | s 2>&1 | grep -c 'Không có quyền')" 1
kiem "8. khách vãng lai không gọi được" "$(echo "set role anon; select pos_changes_since('$Q');" | s 2>&1 | grep -c 'permission denied')" 1
nghe() { (vai "$1"; echo "select set_config('realtime.topic','quan:$Q',false) \g /dev/null
select count(*)>0 from realtime.messages where extension='broadcast';") | s 2>&1 | tail -1; }
kiem "9. người của quán nghe được kênh quán mình" "$(nghe $NG)" t
kiem "10. người quán khác KHÔNG nghe được" "$(nghe $LA)" f
kiem "11. không ai đọc thẳng bảng store_changes" "$( (vai $NG; echo "select count(*) from store_changes;") | s 2>&1 | grep -c 'permission denied')" 1

n0=$(s -c "select count(*) from store_changes")
BAN=$(s -c "select id from tables where store_id='$Q' order by table_number offset 40 limit 1"); MON=$(s -c "select jsonb_agg(jsonb_build_object('menu_item_id',id,'quantity',1)) from (select id from menu_items where store_id='$Q' limit 5) m")
(vai $NG; echo "select staff_create_order('$BAN','$MON','cash',gen_random_uuid()) \g /dev/null") | s
kiem "12. một đơn 5 món ở bàn mới chỉ báo một lần" "$(( $(s -c "select count(*) from store_changes") - n0 ))" 1
U=supabase_admin s -c "alter table store_changes add constraint pha check (false) not valid" >/dev/null
kiem "13. phần báo tin hỏng thì đơn vẫn vào" "$( (vai $NG; echo "select (staff_create_order('$BAN','$MON','cash',gen_random_uuid())->>'order_id') is not null;") | s 2>/dev/null)" t
bash "$H/dung-may.sh" d xoa >/dev/null 2>&1
exit $hong
