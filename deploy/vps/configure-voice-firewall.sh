#!/usr/bin/env bash
set -euo pipefail

[[ "$EUID" -eq 0 ]] || { echo "configure-voice-firewall.sh must run as root" >&2; exit 1; }
command -v ufw >/dev/null || { echo "ufw is required" >&2; exit 1; }

ufw allow 443/udp comment 'Orrbit LiveKit TURN UDP'
ufw allow 5349/tcp comment 'Orrbit LiveKit TURN TLS'
ufw allow 7881/tcp comment 'Orrbit LiveKit ICE TCP'
ufw allow 7882:7892/udp comment 'Orrbit LiveKit ICE UDP'

if docker network inspect orrbit_app >/dev/null 2>&1; then
  app_bridge="$(docker network inspect -f '{{index .Options "com.docker.network.bridge.name"}}' orrbit_app)"
  if [[ -z "$app_bridge" ]]; then
    app_bridge="br-$(docker network inspect -f '{{.Id}}' orrbit_app | cut -c1-12)"
  fi
  [[ "$app_bridge" =~ ^[A-Za-z0-9_.-]{1,15}$ ]] || { echo "Invalid Orrbit bridge name" >&2; exit 1; }
  ufw allow in on "$app_bridge" to any port 7880 proto tcp comment 'Orrbit API to LiveKit'
fi
