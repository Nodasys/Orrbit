#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
INSTALL_DIR="${ROOT_DIR}/data/installation"

if [[ ! -d "${INSTALL_DIR}" ]]; then
  echo "No installation markers found at ${INSTALL_DIR}"
  exit 0
fi

echo "Applying Orrbit installation configuration from ${INSTALL_DIR}…"

if [[ -f "${INSTALL_DIR}/startup.json" ]]; then
  START_AUTOMATICALLY="$(node -pe "JSON.parse(require('fs').readFileSync('${INSTALL_DIR}/startup.json','utf8')).startAutomatically")"
  if [[ "${START_AUTOMATICALLY}" == "true" ]]; then
    echo "Enabling Orrbit autostart via systemd user service marker"
    mkdir -p "${HOME}/.config/systemd/user"
    cat > "${HOME}/.config/systemd/user/orrbit.service" <<EOF
[Unit]
Description=Orrbit
After=network-online.target

[Service]
Type=simple
WorkingDirectory=${ROOT_DIR}
ExecStart=/usr/bin/env bash ${ROOT_DIR}/deploy/raspberry/scripts/restart-rpi.sh
Restart=on-failure

[Install]
WantedBy=default.target
EOF
    systemctl --user daemon-reload || true
    systemctl --user enable orrbit.service || true
    systemctl --user start orrbit.service || true
  else
    systemctl --user disable orrbit.service 2>/dev/null || true
  fi
fi

if [[ -f "${INSTALL_DIR}/network.json" ]]; then
  ACCESS_URL="$(node -pe "JSON.parse(require('fs').readFileSync('${INSTALL_DIR}/network.json','utf8')).accessUrl || ''")"
  LAN="$(node -pe "JSON.parse(require('fs').readFileSync('${INSTALL_DIR}/network.json','utf8')).localNetworkAccess")"
  if [[ "${LAN}" == "true" && -n "${ACCESS_URL}" ]]; then
    echo "Local network access enabled: ${ACCESS_URL}"
  else
    echo "Local-only network mode configured"
  fi
fi

if [[ -f "${INSTALL_DIR}/backup-schedule.json" ]]; then
  NEXT="$(node -pe "JSON.parse(require('fs').readFileSync('${INSTALL_DIR}/backup-schedule.json','utf8')).nextScheduledAt || 'manual'")"
  echo "Backup schedule applied. Next backup: ${NEXT}"
fi

echo "Installation configuration applied."
