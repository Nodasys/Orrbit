#!/usr/bin/env bash
# Read-only Raspberry Pi audit. Does not modify the system.
set -euo pipefail

echo "=== Orrbit Raspberry Pi audit ==="
echo "Timestamp: $(date -Is 2>/dev/null || date)"

echo
echo "--- System ---"
uname -a || true
echo "Architecture: $(uname -m)"
if [[ -f /etc/os-release ]]; then
  grep -E '^(PRETTY_NAME|VERSION_ID|ID)=' /etc/os-release || true
fi

echo
echo "--- Resources ---"
free -h 2>/dev/null || true
df -h / 2>/dev/null || true

echo
echo "--- Network ---"
hostname
hostname -I 2>/dev/null || ip -4 addr show scope global 2>/dev/null || true

echo
echo "--- Docker ---"
if command -v docker >/dev/null 2>&1; then
  docker --version
  docker compose version 2>/dev/null || docker-compose --version 2>/dev/null || echo "Docker Compose: not found"
  docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}' 2>/dev/null || true
else
  echo "Docker: not installed"
fi

echo
echo "--- Listening ports (first 25) ---"
if command -v ss >/dev/null 2>&1; then
  ss -tulpn 2>/dev/null | head -25 || true
elif command -v netstat >/dev/null 2>&1; then
  netstat -tulpn 2>/dev/null | head -25 || true
fi

echo
echo "--- Firewall ---"
if command -v ufw >/dev/null 2>&1; then
  sudo ufw status verbose 2>/dev/null || ufw status 2>/dev/null || echo "ufw: permission denied"
else
  echo "ufw: not installed"
fi

echo
echo "--- Existing Orrbit paths ---"
for path in /home/laxyny/orrbit /home/laxyny/orrbit/app /home/laxyny/orrbit/data; do
  if [[ -e "$path" ]]; then
    ls -la "$path" 2>/dev/null || true
  else
    echo "$path: missing"
  fi
done

echo
echo "=== Audit complete (no changes made) ==="
