#!/usr/bin/env bash
set -euo pipefail

[[ "$EUID" -eq 0 ]] || { echo "configure-voice-firewall.sh must run as root" >&2; exit 1; }
command -v ufw >/dev/null || { echo "ufw is required" >&2; exit 1; }

ufw allow 443/udp comment 'Orrbit LiveKit TURN UDP'
ufw allow 5349/tcp comment 'Orrbit LiveKit TURN TLS'
ufw allow 7881/tcp comment 'Orrbit LiveKit ICE TCP'
ufw allow 7882:7892/udp comment 'Orrbit LiveKit ICE UDP'
ufw allow in on orrbit-app0 to any port 7880 proto tcp comment 'Orrbit API to LiveKit'
