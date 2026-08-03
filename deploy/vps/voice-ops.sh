#!/usr/bin/env bash
set -euo pipefail

ACTION="${1:-status}"
ORRBIT_ROOT="${ORRBIT_ROOT:-/opt/orrbit}"
CURRENT="$(readlink -f "$ORRBIT_ROOT/current")"
ENV_FILE="$ORRBIT_ROOT/config/.env"
[[ "$CURRENT" == /opt/orrbit/releases/* && -f "$ENV_FILE" ]] || { echo "Orrbit is not deployed" >&2; exit 1; }

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
compose=(docker compose --env-file "$ENV_FILE" -f "$CURRENT/deploy/vps/docker-compose.yml")

case "$ACTION" in
  status)
    "${compose[@]}" ps livekit media-redis api caddy
    ;;
  health)
    curl -fsS --max-time 5 http://127.0.0.1:7880/ >/dev/null
    curl -fsS --max-time 10 "https://$ORRBIT_DOMAIN/health" >/dev/null
    docker exec orrbit-api node -e 'fetch("http://host.docker.internal:7880/", { signal: AbortSignal.timeout(5000) }).then((response) => { if (!response.ok) throw new Error(`HTTP ${response.status}`); }).catch((error) => { console.error(error.message); process.exit(1); })'
    docker exec -e REDISCLI_AUTH="$MEDIA_REDIS_PASSWORD" orrbit-media-redis redis-cli -h 127.0.0.1 -p 6380 ping | grep -qx PONG
    echo "Voice infrastructure is healthy."
    ;;
  logs)
    "${compose[@]}" logs --tail=200 livekit media-redis
    ;;
  restart)
    "${compose[@]}" restart media-redis livekit
    ;;
  *)
    echo "Usage: voice-ops.sh [status|health|logs|restart]" >&2
    exit 1
    ;;
esac
