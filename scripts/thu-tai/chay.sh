#!/usr/bin/env bash
# Chạy mô phỏng cho MỘT cách đọc, trên máy cùng tên:  bash scripts/thu-tai/chay.sh <a|b|c> <thư mục kết quả> [PHA]
# MAY=<chữ cái> để đặt tên máy khác tên cách đọc (chạy cùng một cách trên hai cỡ RAM); RAM_MB truyền thẳng cho dung-may.sh
# Cần admin-web/node_modules (đường dẫn trong NM) để dùng đúng thư viện Realtime của admin-web.
set -euo pipefail
export MSYS_NO_PATHCONV=1
CACH="$1"; M="${MAY:-$1}"; RA="$2"; P="mevo-tai-$M"; H="$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || pwd)"; NM="${NM:?đường dẫn admin-web/node_modules}"
mkdir -p "$RA"
[[ "$CACH" == c ]] || export DEN=169 # cách a, b: đúng máy chủ lúc chưa có lớp đọc mới
bash "$H/dung-may.sh" "$M" > "$RA/$M-dung.log" 2>&1
sql() { docker exec -i -e PGPASSWORD=thu-tai-noi-bo "$P-db" psql -h 127.0.0.1 -U "$1" -d postgres -v ON_ERROR_STOP=1 -Atq; }
sql supabase_admin < "$H/du-lieu.sql" >> "$RA/$M-dung.log" 2>&1
echo "notify pgrst,'reload schema'; select pg_stat_statements_reset(); select pg_stat_reset();" | sql supabase_admin >/dev/null
# Đồng hồ máy: 5 giây một dòng (RAM, mượn đĩa, chip, chờ đĩa, chờ RAM)
docker run -d --rm --name "$P-do" --privileged --pid=host alpine:latest nsenter -t 1 -m -- sh -c "cd /sys/fs/cgroup/mevo-nano-$M; while [ -f memory.current ]; do echo \$(date +%s) \$(cat memory.current memory.swap.current) \$(awk '/usage_usec|throttled_usec/{print \$2}' cpu.stat) \$(awk '{print \$5}' io.pressure memory.pressure | cut -d= -f2) \$(awk '/^(pgmajfault|pswpin|pswpout) /{print \$2}' memory.stat) \$(awk '{for(i=2;i<=5;i++){split(\$i,a,\"=\");s[a[1]]+=a[2]}}END{print s[\"rbytes\"]+0,s[\"wbytes\"]+0}' io.stat); sleep 5; done" >/dev/null
docker run --rm --name "$P-sim" --network "$P" --entrypoint node -e CACH="$CACH" -e SECRET=thu-tai-noi-bo-khong-dung-cho-may-that-32 ${3:+-e PHA="$3"} ${THU:+-e THU="$THU"} \
  -v "$H/mo-phong.mjs:/app/mo-phong.mjs:ro" -v "$NM:/app/node_modules:ro" public.ecr.aws/supabase/studio:2026.11.30-sha-2135b29 /app/mo-phong.mjs > "$RA/$M.jsonl" 2> "$RA/$M.err" || true
docker logs "$P-do" > "$RA/$M-may.txt" 2>/dev/null || true; docker rm -f "$P-do" >/dev/null 2>&1 || true
echo "select left(regexp_replace(query,'\s+',' ','g'),110)||' | '||calls||' | '||round(total_exec_time)||' | '||round(mean_exec_time::numeric,1) from extensions.pg_stat_statements order by total_exec_time desc limit 25;
  select 'TONG | '||sum(calls)||' | '||round(sum(total_exec_time)) from extensions.pg_stat_statements;" | sql supabase_admin > "$RA/$M-sql.txt" 2>&1 || true
docker logs "$P-db" 2>&1 | grep -E "ERROR|FATAL|WARNING|PANIC" | sed 's/^.*\(ERROR\|FATAL\|WARNING\|PANIC\)/\1/' | sort | uniq -c | sort -rn | head -20 > "$RA/$M-loi-db.txt" || true
docker logs "$P-rt" > "$RA/$M-rt.log" 2>&1 || true
