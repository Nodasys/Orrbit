#!/usr/bin/env bash
set -euo pipefail

ORRBIT_ROOT="${ORRBIT_ROOT:-/opt/orrbit}"
ENV_FILE="$ORRBIT_ROOT/config/.env"

[[ -f "$ENV_FILE" ]] || { echo "Missing $ENV_FILE" >&2; exit 1; }

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
[[ "${ORRBIT_DOMAIN:-}" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Invalid ORRBIT_DOMAIN" >&2; exit 1; }

upsert_env() {
  local key="$1" value="$2" tmp
  [[ "$key" =~ ^[A-Z0-9_]+$ && "$value" != *$'\n'* ]] || return 1
  tmp="$(mktemp "$ORRBIT_ROOT/config/.env.XXXXXX")"
  awk -v key="$key" -v value="$value" '
    BEGIN { found = 0 }
    $0 ~ "^" key "=" { if (!found) print key "=" value; found = 1; next }
    { print }
    END { if (!found) print key "=" value }
  ' "$ENV_FILE" >"$tmp"
  chmod 0600 "$tmp"
  mv -f "$tmp" "$ENV_FILE"
}

LIVEKIT_API_KEY="${LIVEKIT_API_KEY:-LK$(openssl rand -hex 8)}"
LIVEKIT_API_SECRET="${LIVEKIT_API_SECRET:-$(openssl rand -hex 32)}"
MEDIA_REDIS_PASSWORD="${MEDIA_REDIS_PASSWORD:-$(openssl rand -hex 32)}"
[[ "$LIVEKIT_API_KEY" =~ ^[A-Za-z0-9_-]{12,64}$ ]] || { echo "Invalid LIVEKIT_API_KEY" >&2; exit 1; }
[[ "$LIVEKIT_API_SECRET" =~ ^[A-Za-z0-9_-]{32,128}$ ]] || { echo "Invalid LIVEKIT_API_SECRET" >&2; exit 1; }
[[ "$MEDIA_REDIS_PASSWORD" =~ ^[A-Za-z0-9_-]{32,128}$ ]] || { echo "Invalid MEDIA_REDIS_PASSWORD" >&2; exit 1; }

upsert_env VOICE_ENABLED true
upsert_env LIVEKIT_API_URL http://host.docker.internal:7880
upsert_env LIVEKIT_WS_URL "wss://$ORRBIT_DOMAIN"
upsert_env LIVEKIT_API_KEY "$LIVEKIT_API_KEY"
upsert_env LIVEKIT_API_SECRET "$LIVEKIT_API_SECRET"
upsert_env MEDIA_REDIS_PASSWORD "$MEDIA_REDIS_PASSWORD"

umask 077
printf '%s: %s\n' "$LIVEKIT_API_KEY" "$LIVEKIT_API_SECRET" >"$ORRBIT_ROOT/config/livekit-keys"
cat >"$ORRBIT_ROOT/config/livekit.yaml" <<EOF
port: 7880
bind_addresses:
  - 0.0.0.0
rtc:
  tcp_port: 7881
  port_range_start: 7882
  port_range_end: 7892
  use_external_ip: true
redis:
  address: 127.0.0.1:6380
  password: $MEDIA_REDIS_PASSWORD
turn:
  enabled: true
  domain: $ORRBIT_DOMAIN
  udp_port: 443
  tls_port: 5349
  cert_file: /caddy-data/caddy/certificates/acme-v02.api.letsencrypt.org-directory/$ORRBIT_DOMAIN/$ORRBIT_DOMAIN.crt
  key_file: /caddy-data/caddy/certificates/acme-v02.api.letsencrypt.org-directory/$ORRBIT_DOMAIN/$ORRBIT_DOMAIN.key
prometheus_port: 6789
webhook:
  api_key: $LIVEKIT_API_KEY
  urls:
    - http://127.0.0.1:4000/api/voice/webhook
logging:
  json: true
  level: info
room:
  auto_create: false
  empty_timeout: 300
EOF
chmod 0600 "$ORRBIT_ROOT/config/livekit-keys" "$ORRBIT_ROOT/config/livekit.yaml"
