#!/usr/bin/env bash
set -euo pipefail

RPI_HOST="${RPI_HOST:-192.168.1.21}"
RPI_USER="${RPI_USER:-laxyny}"
RPI_SSH_KEY="${RPI_SSH_KEY:-$HOME/.ssh/id_ed25519_orrbit}"
ORRBIT_HOME="${ORRBIT_HOME:-/home/$RPI_USER/orrbit}"
SSH_OPTS=(-o StrictHostKeyChecking=accept-new -i "$RPI_SSH_KEY")

fail=0

echo "=== Orrbit Raspberry Pi health check ==="

if ssh "${SSH_OPTS[@]}" -o ConnectTimeout=8 "$RPI_USER@$RPI_HOST" true 2>/dev/null; then
  echo "[ok] SSH"
else
  echo "[fail] SSH to $RPI_USER@$RPI_HOST" >&2
  fail=1
fi

if curl -fsS "http://$RPI_HOST:4000/health"; then
  echo
  echo "[ok] API /health"
else
  echo "[fail] API /health at http://$RPI_HOST:4000" >&2
  fail=1
fi

if nc -z -w 3 "$RPI_HOST" 5432 2>/dev/null; then
  echo "[warn] PostgreSQL port 5432 is reachable from this machine (should be internal only)" >&2
else
  echo "[ok] PostgreSQL not exposed on LAN"
fi

if nc -z -w 3 "$RPI_HOST" 6379 2>/dev/null; then
  echo "[warn] Redis port 6379 is reachable from this machine (should be internal only)" >&2
else
  echo "[ok] Redis not exposed on LAN"
fi

exit "$fail"
