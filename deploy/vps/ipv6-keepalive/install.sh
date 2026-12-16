#!/usr/bin/env bash
# Run as root on the server. Undo with: install.sh --remove
set -euo pipefail
cd "$(dirname "$0")"
unit=orrbit-ipv6-keepalive

if [ "${1:-}" = "--remove" ]; then
  systemctl disable --now "$unit.timer"
  rm -f "/etc/systemd/system/$unit.timer" "/etc/systemd/system/$unit.service" "/usr/local/bin/$unit"
  systemctl daemon-reload
  exit 0
fi

install -m 0755 ipv6-keepalive.sh "/usr/local/bin/$unit"
install -m 0644 "$unit.service" "$unit.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now "$unit.timer"
