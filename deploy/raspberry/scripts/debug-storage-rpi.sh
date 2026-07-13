#!/usr/bin/env bash
set -euo pipefail
ssh -o IdentitiesOnly=yes -i ~/.ssh/id_ed25519_orrbit laxyny@192.168.1.21 <<'EOF'
docker exec orrbit-rpi-api ls -la /app/apps/api/storage/uploads || true
docker exec orrbit-rpi-api ls -la /app/apps/api/src/storage/uploads 2>/dev/null || echo "no src/storage/uploads"
docker exec orrbit-rpi-api grep -A2 "checkStorage" /app/apps/api/src/routes/health.routes.ts 2>/dev/null || echo "no health.routes in src"
curl -s http://127.0.0.1:4000/health
echo
EOF
