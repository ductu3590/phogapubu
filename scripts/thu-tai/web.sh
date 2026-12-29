#!/usr/bin/env bash
# Chạy admin-web (mã trong worktree này) nối vào MÁY THỬ, không bao giờ nối máy chủ thật.
#   CONG=55440 bash scripts/thu-tai/dung-may.sh e   rồi nạp du-lieu.sql, sau đó:  bash scripts/thu-tai/web.sh [55440] [3055]
# Đăng nhập: nguoi1@thu.test (chủ quán), nguoi2 (thu ngân), nguoi3…8 (nhân viên); mật khẩu ở dòng MK dưới đây (chỉ có trên máy thử).
set -euo pipefail
CONG="${1:-55440}"; WEB="${2:-3055}"; MK=thu-tai-1234; SECRET=thu-tai-noi-bo-khong-dung-cho-may-that-32; U="http://127.0.0.1:$CONG"
H="$(cd "$(dirname "$0")/../../admin-web" && pwd)"
[[ -e "$H/.env.local" || -e "$H/.env" ]] && { echo "DỪNG: admin-web có tệp .env, có thể trỏ vào máy chủ thật"; exit 1; }
b64() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
jwt() { local h p; h=$(printf '{"alg":"HS256","typ":"JWT"}' | b64); p=$(printf '{"role":"%s","iss":"supabase","iat":1700000000,"exp":2000000000}' "$1" | b64); printf '%s.%s.%s' "$h" "$p" "$(printf '%s.%s' "$h" "$p" | openssl dgst -sha256 -hmac "$SECRET" -binary | b64)"; }
S=$(jwt service_role)
for n in 1 2 3 4 5 6 7 8; do
  curl -sf -o /dev/null -X PUT "$U/auth/v1/admin/users/20000000-0000-0000-0000-00000000000$n" -H "apikey: $S" -H "Authorization: Bearer $S" -H 'content-type: application/json' -d "{\"password\":\"$MK\"}" || echo "không đặt được mật khẩu nguoi$n"
done
export NEXT_PUBLIC_SUPABASE_URL="$U" NEXT_PUBLIC_SUPABASE_ANON_KEY="$(jwt anon)" SUPABASE_SERVICE_ROLE_KEY="$S" SUPABASE_JWT_SECRET="$SECRET"
cd "$H"
if [[ -n "${BUILD:-}" ]]; then npx next build && exec npx next start -H 127.0.0.1 -p "$WEB"; fi   # BUILD=1: bản build như trên Vercel
exec npx next dev -H 127.0.0.1 -p "$WEB"
