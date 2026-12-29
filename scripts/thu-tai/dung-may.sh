#!/usr/bin/env bash
# Dựng MỘT máy Supabase giả lập gói Free (Nano) trong Docker để thử tải. Không bao giờ nối tới máy chủ thật.
#   bash scripts/thu-tai/dung-may.sh <a|b|c>        dựng + nạp toàn bộ migration đã commit
#   bash scripts/thu-tai/dung-may.sh <a|b|c> xoa    xoá sạch máy đó
#   DEN=169 …  chỉ nạp migration tới số đó (cách a, b: máy chủ chưa có lớp đọc mới)
#   CONG=55440 …  mở http://127.0.0.1:55440 như địa chỉ Supabase, để chạy admin-web thật nối vào máy thử
# RAM / đĩa / chip của Postgres + PostgREST + Auth bị khoá CHUNG trong một cgroup, như chung một máy Nano.
# Realtime để ngoài: trên Supabase thật nó chạy ở cụm máy riêng, chỉ phần truy vấn của nó rơi vào Postgres.
set -euo pipefail
export MSYS_NO_PATHCONV=1
M="${1:?a|b|c}"; [[ "$M" =~ ^[a-z]$ ]] || { echo "tên máy là một chữ cái"; exit 1; }
P="mevo-tai-$M"; CG="mevo-nano-$M"
RAM_MB="${RAM_MB:-300}"        # 407MB của Nano trừ ~107MB hệ điều hành + dịch vụ nền không dựng ở đây
SWAP_MB="${SWAP_MB:-1024}"
CPU="${CPU:-0.8}"              # 2 nhân ARM dùng chung ~ 0,8 nhân máy để bàn này
IOPS="${IOPS:-250}"; BPS="${BPS:-5242880}"   # mức nền công bố của Nano: 250 IOPS, 5MB/s
R=public.ecr.aws/supabase
PG=supabase/postgres:17.6.1.178; REST=$R/postgrest:v16.7; AUTH=$R/gotrue:v2.199.0; RT=$R/realtime:v2.191.0
root() { docker run --rm --privileged --pid=host alpine:latest nsenter -t 1 -m -- sh -c "$1"; }
xoa() {
  for c in db rest auth rt sim cong; do docker rm -f -v "$P-$c" >/dev/null 2>&1 || true; done
  docker network rm "$P" >/dev/null 2>&1 || true
  root "rmdir /sys/fs/cgroup/$CG 2>/dev/null; true"
}
xoa
[[ "${2:-}" == xoa ]] && { echo "đã xoá $P"; exit 0; }

# Mật khẩu / khoá chỉ dùng cho máy thử này (không mở cổng ra ngoài mạng Docker riêng).
PW=thu-tai-noi-bo; SECRET=thu-tai-noi-bo-khong-dung-cho-may-that-32
b64() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
jwt() { local h p; h=$(printf '{"alg":"HS256","typ":"JWT"}' | b64); p=$(printf '{"role":"%s","iss":"supabase","iat":1700000000,"exp":2000000000}' "$1" | b64); printf '%s.%s.%s' "$h" "$p" "$(printf '%s.%s' "$h" "$p" | openssl dgst -sha256 -hmac "$SECRET" -binary | b64)"; }

root "cd /sys/fs/cgroup && echo '+cpu +io +memory' > cgroup.subtree_control 2>/dev/null; mkdir -p $CG && echo '+cpu +io +memory' > $CG/cgroup.subtree_control"
docker network create "$P" >/dev/null
docker run -d --name "$P-db" --network "$P" --network-alias db --cgroup-parent "/$CG" --shm-size 512m \
  -e POSTGRES_PASSWORD=$PW -e JWT_SECRET=$SECRET -e JWT_EXP=36000 "$PG" \
  postgres -c config_file=/etc/postgresql/postgresql.conf -c shared_buffers=286728kB -c work_mem=2184kB -c max_connections=60 \
  -c max_wal_size=1GB -c max_worker_processes=6 -c jit=off -c wal_level=logical -c log_min_duration_statement=-1 \
  -c random_page_cost=1.1 -c effective_cache_size=384MB >/dev/null
q() { docker exec -i -e PGPASSWORD=$PW "$P-db" psql -h 127.0.0.1 -U "${U:-postgres}" -d postgres -v ON_ERROR_STOP=1 -q "$@"; }
for _ in $(seq 90); do q -Atc 'select 1' >/dev/null 2>&1 && break; sleep 1; done
U=supabase_admin q -c "create schema if not exists _realtime; alter schema _realtime owner to supabase_admin; create extension if not exists pg_stat_statements with schema extensions;
  alter role authenticator password '$PW'; alter role supabase_auth_admin password '$PW'; alter role supabase_admin password '$PW';"
docker run -d --name "$P-auth" --network "$P" --network-alias auth --cgroup-parent "/$CG" \
  -e GOTRUE_API_HOST=0.0.0.0 -e GOTRUE_API_PORT=9999 -e API_EXTERNAL_URL=http://auth:9999 -e GOTRUE_SITE_URL=http://localhost \
  -e GOTRUE_DB_DRIVER=postgres -e "GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:$PW@db:5432/postgres" \
  -e GOTRUE_JWT_SECRET=$SECRET -e GOTRUE_JWT_EXP=36000 -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated \
  -e GOTRUE_JWT_ADMIN_ROLES=service_role -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=true "$AUTH" >/dev/null
docker run -d --name "$P-rt" --network "$P" --network-alias realtime-dev.rt \
  -e PORT=4000 -e DB_HOST=db -e DB_PORT=5432 -e DB_USER=supabase_admin -e DB_PASSWORD=$PW -e DB_NAME=postgres \
  -e DB_AFTER_CONNECT_QUERY='SET search_path TO _realtime' -e DB_ENC_KEY=supabaserealtime -e API_JWT_SECRET=$SECRET -e METRICS_JWT_SECRET=$SECRET \
  -e SECRET_KEY_BASE=UpNVntn3cDxHJpq99YMc1T1AQgQpc8kfYTuRgBiYa15BLrx8etQoXz3gZv1/u2oq -e ERL_AFLAGS='-proto_dist inet_tcp' \
  -e DNS_NODES="''" -e RLIMIT_NOFILE=10000 -e APP_NAME=realtime -e SEED_SELF_HOST=true -e RUN_JANITOR=true -e DB_POOL_SIZE=5 "$RT" >/dev/null
for _ in $(seq 60); do q -Atc "select 1 from auth.users limit 0; select 1 from pg_proc p join pg_namespace n on n.oid=pronamespace where nspname='realtime' and proname='send'" 2>/dev/null | grep -q 1 && break; sleep 1; done
# Migration đúng từng byte đã commit (Windows đổi LF→CRLF lúc checkout, làm hỏng chuỗi neo).
git -C "$(git rev-parse --show-toplevel)" -c core.autocrlf=false archive HEAD supabase/migrations | docker exec -i "$P-db" tar -x -C /tmp
docker exec -e PGPASSWORD=$PW -e LC_ALL=C -e DEN="${DEN:-9999}" "$P-db" bash -c 'cd /tmp/supabase/migrations; n=0; for f in $(ls | LC_ALL=C sort); do s=${f%%[!0-9]*}; [ "$((10#${s:-0}))" -gt "$DEN" ] && continue; o=$(psql -U postgres -h 127.0.0.1 -d postgres -v ON_ERROR_STOP=1 -q -f $f 2>&1 >/dev/null) || { echo "HỎNG $f"; echo "$o" | tail -15; exit 1; }; n=$((n+1)); done; echo "nạp $n migration"'
docker run -d --name "$P-rest" --network "$P" --network-alias rest --cgroup-parent "/$CG" \
  -e "PGRST_DB_URI=postgres://authenticator:$PW@db:5432/postgres" -e PGRST_DB_SCHEMAS=public -e PGRST_DB_EXTRA_SEARCH_PATH=public,extensions \
  -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET=$SECRET -e PGRST_DB_POOL=10 "$REST" >/dev/null
if [[ -n "${CONG:-}" ]]; then
  H="$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || pwd)"
  docker run -d --name "$P-cong" --network "$P" -p "127.0.0.1:$CONG:8000" -v "$H/cong.mjs:/cong.mjs:ro" --entrypoint node "$R/studio:2026.11.30-sha-2135b29" /cong.mjs >/dev/null
fi
# Khoá cỡ máy SAU khi nạp xong cho nhanh; số đo chỉ tính từ lúc đã khoá.
root "cd /sys/fs/cgroup/$CG; for d in 8:32 8:48; do echo \"\$d rbps=$BPS wbps=$BPS riops=$IOPS wiops=$IOPS\" > io.max; done;
  echo $((SWAP_MB*1048576)) > memory.swap.max; echo $((RAM_MB*1048576)) > memory.max; echo '$(awk "BEGIN{print int($CPU*100000)}") 100000' > cpu.max; grep . memory.max memory.swap.max cpu.max io.max; cat cgroup.procs | wc -l; ls -d */ "
echo "ANON=$(jwt anon)"; echo "SERVICE=$(jwt service_role)"
