#!/usr/bin/env bash
set -euo pipefail

ORRBIT_HOME="${ORRBIT_HOME:-/home/laxyny/orrbit}"
ENV_FILE="${ORRBIT_CONFIG_DIR:-$ORRBIT_HOME/config}/.env"

if [[ -f "$ENV_FILE" ]]; then
  echo "Refusing to overwrite existing secrets: $ENV_FILE" >&2
  exit 1
fi

gen_b64() {
  openssl rand -base64 32
}

gen_hex() {
  openssl rand -hex 32
}

POSTGRES_PASSWORD="$(gen_hex)"
REDIS_PASSWORD="$(gen_hex)"
JWT_ACCESS_SECRET="$(gen_hex)"
JWT_REFRESH_SECRET="$(gen_hex)"
ENCRYPTION_MASTER_KEY="$(gen_b64)"

mkdir -p "$(dirname "$ENV_FILE")"

cat >"$ENV_FILE" <<EOF
NODE_ENV=production
ORRBIT_SELF_HOSTED=true

API_HOST=0.0.0.0
API_PORT=4000
CORS_ORIGIN=http://localhost:5173

PUBLIC_BASE_URL=http://192.168.1.21:4000
APP_BASE_URL=http://192.168.1.21:4000

POSTGRES_USER=orrbit
POSTGRES_PASSWORD=${POSTGRES_PASSWORD}
POSTGRES_DB=orrbit
REDIS_PASSWORD=${REDIS_PASSWORD}

DATABASE_URL=postgresql://orrbit:${POSTGRES_PASSWORD}@postgres:5432/orrbit?schema=public
REDIS_URL=redis://:${REDIS_PASSWORD}@redis:6379

JWT_ACCESS_SECRET=${JWT_ACCESS_SECRET}
JWT_REFRESH_SECRET=${JWT_REFRESH_SECRET}
JWT_ACCESS_TTL=15m
JWT_REFRESH_TTL=30d

ENCRYPTION_MASTER_KEY=${ENCRYPTION_MASTER_KEY}
ENCRYPTION_KEY_VERSION=1

STORAGE_DRIVER=local
STORAGE_LOCAL_DIR=./storage/uploads

TOTP_ISSUER=Orrbit
EMAIL_FROM=noreply@orrbit.local

GIF_DEFAULT_PROVIDER=internal

ORRBIT_HOME=${ORRBIT_HOME}
ORRBIT_DATA_DIR=${ORRBIT_HOME}/data
ORRBIT_CONFIG_DIR=${ORRBIT_HOME}/config
API_PUBLISH_PORT=4000
EOF

chmod 600 "$ENV_FILE"
echo "Wrote $ENV_FILE (permissions 600). Secrets are not printed."
