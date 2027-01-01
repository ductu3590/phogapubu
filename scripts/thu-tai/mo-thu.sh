#!/usr/bin/env bash
# Mở bản thử cho người test: máy Supabase trong Docker + admin-web bản build, tại http://localhost:3055
#   bash scripts/thu-tai/mo-thu.sh          dữ liệu mẫu mới tinh
#   bash scripts/thu-tai/dung-may.sh e xoa  dọn khi test xong
set -euo pipefail
H="$(cd "$(dirname "$0")" && pwd)"
CONG=55440 RAM_MB=1500 CPU=2 bash "$H/dung-may.sh" e >/dev/null
for f in du-lieu du-lieu-dat-truoc; do
  docker exec -i -e PGPASSWORD=thu-tai-noi-bo mevo-tai-e-db psql -h 127.0.0.1 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -Atq < "$H/$f.sql"
done
BUILD=1 exec bash "$H/web.sh" 55440 3055
