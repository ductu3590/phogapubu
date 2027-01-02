#!/usr/bin/env bash
# Làm mới bàn đang ngồi + khách đặt của "Quán mẫu kiểu Yên Garden" trên máy thử (không đụng máy chủ thật).
set -euo pipefail
docker exec -i -e PGPASSWORD=thu-tai-noi-bo mevo-tai-e-db psql -h 127.0.0.1 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -Atq < "$(dirname "$0")/du-lieu-thao-tac-ban.sql"
