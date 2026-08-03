#!/usr/bin/env bash
set -euo pipefail

DOMAIN="${1:-}"
ORRBIT_ROOT="${2:-/opt/orrbit}"

if [[ "${EUID}" -ne 0 || ! "$DOMAIN" =~ ^[A-Za-z0-9.-]+$ || "$ORRBIT_ROOT" != /opt/orrbit ]]; then
  echo "Usage as root: bootstrap-vps.sh <public-domain> /opt/orrbit" >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get upgrade -y
apt-get install -y ca-certificates curl fail2ban gnupg unattended-upgrades ufw
timedatectl set-timezone Europe/Paris

install -m 0755 -d /etc/apt/keyrings
if [[ ! -s /etc/apt/keyrings/docker.asc ]]; then
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
fi
. /etc/os-release
printf '%s\n' \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
  >/etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker

id -u orrbit >/dev/null 2>&1 || useradd --create-home --shell /bin/bash orrbit
usermod -aG docker orrbit
install -d -m 0700 -o orrbit -g orrbit /home/orrbit/.ssh
if [[ -s /root/.ssh/authorized_keys && ! -s /home/orrbit/.ssh/authorized_keys ]]; then
  install -m 0600 -o orrbit -g orrbit /root/.ssh/authorized_keys /home/orrbit/.ssh/authorized_keys
fi

install -d -m 0755 -o orrbit -g orrbit "$ORRBIT_ROOT" "$ORRBIT_ROOT/releases"
install -d -m 0700 -o orrbit -g orrbit "$ORRBIT_ROOT/config" "$ORRBIT_ROOT/data"
for directory in postgres redis uploads backups reliability caddy/data caddy/config; do
  install -d -m 0700 -o orrbit -g orrbit "$ORRBIT_ROOT/data/$directory"
done

ENV_FILE="$ORRBIT_ROOT/config/.env"
if [[ ! -f "$ENV_FILE" ]]; then
  POSTGRES_PASSWORD="$(openssl rand -hex 32)"
  REDIS_PASSWORD="$(openssl rand -hex 32)"
  JWT_ACCESS_SECRET="$(openssl rand -hex 48)"
  JWT_REFRESH_SECRET="$(openssl rand -hex 48)"
  ENCRYPTION_MASTER_KEY="$(openssl rand -base64 32)"
  UPDATER_INTERNAL_TOKEN="$(openssl rand -hex 48)"
  METRICS_TOKEN="$(openssl rand -hex 32)"

  umask 077
  cat >"$ENV_FILE" <<EOF
ORRBIT_DOMAIN=$DOMAIN
ORRBIT_DATA_DIR=$ORRBIT_ROOT/data
ORRBIT_CONFIG_DIR=$ORRBIT_ROOT/config
NODE_ENV=production
ORRBIT_SELF_HOSTED=true
API_HOST=0.0.0.0
API_PORT=4000
CORS_ORIGIN=null,https://$DOMAIN,http://localhost:5173
PUBLIC_BASE_URL=https://$DOMAIN
APP_BASE_URL=https://$DOMAIN
POSTGRES_USER=orrbit
POSTGRES_PASSWORD=$POSTGRES_PASSWORD
POSTGRES_DB=orrbit
REDIS_PASSWORD=$REDIS_PASSWORD
DATABASE_URL=postgresql://orrbit:$POSTGRES_PASSWORD@postgres:5432/orrbit?schema=public
REDIS_URL=redis://:$REDIS_PASSWORD@redis:6379
JWT_ACCESS_SECRET=$JWT_ACCESS_SECRET
JWT_REFRESH_SECRET=$JWT_REFRESH_SECRET
JWT_ACCESS_TTL=15m
JWT_REFRESH_TTL=30d
ENCRYPTION_MASTER_KEY=$ENCRYPTION_MASTER_KEY
ENCRYPTION_KEY_VERSION=1
UPDATER_BASE_URL=http://127.0.0.1:4001
UPDATER_INTERNAL_TOKEN=$UPDATER_INTERNAL_TOKEN
STORAGE_DRIVER=local
STORAGE_LOCAL_DIR=./storage/uploads
ATTACHMENTS_ENABLED=true
ATTACHMENTS_STORAGE_DRIVER=local
ATTACHMENTS_LOCAL_PATH=./storage/uploads/media
ATTACHMENTS_TEMP_PATH=./storage/uploads/media/temp
ATTACHMENTS_MAX_FILE_SIZE=104857600
MEDIA_INLINE_PROCESSING=false
BACKUP_ENABLED=true
BACKUP_ROOT=./storage/backups
BACKUP_PASSPHRASE_FILE=/run/orrbit/backup-passphrase
BACKUP_CONFIG_PATHS=/run/orrbit/config.env,/run/orrbit/deploy.yml
BACKUP_DAILY_RETENTION=7
BACKUP_WEEKLY_RETENTION=4
BACKUP_MONTHLY_RETENTION=6
BACKUP_RPO_HOURS=24
BACKUP_RTO_MINUTES=120
BACKUP_SCHEDULE_UTC=02:00
BACKUP_RESTORE_TEST_DAYS=7
BACKUP_REMOTE_DEST=
METRICS_TOKEN=$METRICS_TOKEN
TOTP_ISSUER=Orrbit
EMAIL_FROM=noreply@$DOMAIN
GIF_DEFAULT_PROVIDER=internal
EOF
  openssl rand -base64 48 >"$ORRBIT_ROOT/config/backup-passphrase"
  chown orrbit:orrbit "$ENV_FILE" "$ORRBIT_ROOT/config/backup-passphrase"
  chmod 0600 "$ENV_FILE" "$ORRBIT_ROOT/config/backup-passphrase"
else
  echo "Keeping existing $ENV_FILE"
fi

cat >/etc/ssh/sshd_config.d/00-orrbit-hardening.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
MaxAuthTries 3
EOF
rm -f /etc/ssh/sshd_config.d/60-orrbit-hardening.conf
sshd -t
systemctl reload ssh
passwd -l root >/dev/null
touch /etc/cloud/cloud-init.disabled
cloud-init clean --logs 2>/dev/null || true
systemctl reset-failed cloud-init.service 2>/dev/null || true

cat >/etc/fail2ban/jail.d/orrbit-sshd.local <<'EOF'
[sshd]
enabled = true
backend = systemd
maxretry = 5
findtime = 10m
bantime = 1h
EOF
systemctl enable --now fail2ban

cat >/etc/apt/apt.conf.d/52orrbit-unattended-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
Unattended-Upgrade::Automatic-Reboot "false";
EOF

install -d /etc/systemd/journald.conf.d
cat >/etc/systemd/journald.conf.d/orrbit.conf <<'EOF'
[Journal]
SystemMaxUse=500M
MaxRetentionSec=14day
EOF
systemctl restart systemd-journald

ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw allow 5349/tcp
ufw allow 7881/tcp
ufw allow 7882:7892/udp
ufw allow in on orrbit-app0 to any port 7880 proto tcp
ufw --force enable

docker --version
docker compose version
echo "VPS bootstrap complete; existing SSH key access was preserved."
