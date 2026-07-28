#!/usr/bin/env bash
# Post-deploy host configuration: desktop shortcuts, systemd, management commands.
set -euo pipefail

ORRBIT_HOME="${ORRBIT_HOME:-/home/laxyny/orrbit}"
ORRBIT_USER="${ORRBIT_USER:-$(whoami)}"
APP_DIR="${ORRBIT_APP_DIR:-$ORRBIT_HOME/app}"
COMPOSE_DIR="$APP_DIR/deploy/raspberry"
COMPOSE_FILE="$COMPOSE_DIR/docker-compose.raspberry.yml"
ENV_FILE="${ORRBIT_CONFIG_DIR:-$ORRBIT_HOME/config}/.env"
SCRIPT_DIR="$APP_DIR/deploy/raspberry/scripts"

detect_desktop_dir() {
  local dir=""
  if command -v xdg-user-dir >/dev/null 2>&1; then
    dir="$(xdg-user-dir DESKTOP 2>/dev/null || true)"
  fi
  if [[ -z "$dir" || ! -d "$dir" ]]; then
    for candidate in "/home/$ORRBIT_USER/Desktop" "/home/$ORRBIT_USER/Bureau"; do
      if [[ -d "$candidate" ]]; then
        dir="$candidate"
        break
      fi
    done
  fi
  if [[ -n "$dir" && -d "$dir" ]]; then
    echo "$dir"
  fi
}

setup_desktop() {
  local desktop
  desktop="$(detect_desktop_dir || true)"
  if [[ -z "$desktop" ]]; then
    echo "No graphical desktop directory found; skipping .desktop launchers."
    return 0
  fi

  echo "Desktop directory: $desktop"
  ln -sfn "$ORRBIT_HOME" "$desktop/Orrbit Server"

  local icon=""
  for candidate in \
    "$APP_DIR/apps/desktop/public/icon.png" \
    "$APP_DIR/apps/desktop/build/icon.png" \
    "/usr/share/icons/Adwaita/48x48/emblems/emblem-system.png"; do
    if [[ -f "$candidate" ]]; then
      icon="$candidate"
      break
    fi
  done
  [[ -z "$icon" ]] && icon="folder"

  mkdir -p "$HOME/.local/share/applications"

  write_launcher() {
    local name="$1"
    local exec_cmd="$2"
    local file="$HOME/.local/share/applications/orrbit-${name// /-}.desktop"
    cat >"$file" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=Orrbit ${name}
Comment=Orrbit server management
Exec=${exec_cmd}
Icon=${icon}
Terminal=true
Categories=Network;
EOF
    chmod +x "$file"
    cp "$file" "$desktop/Orrbit ${name}.desktop" 2>/dev/null || true
    chmod +x "$desktop/Orrbit ${name}.desktop" 2>/dev/null || true
  }

  write_launcher "Status" "orrbit-status"
  write_launcher "Logs" "orrbit-logs"
  write_launcher "Restart" "orrbit-restart"
  write_launcher "Stop" "orrbit-stop"
  write_launcher "Start" "orrbit-start"
  write_launcher "Folder" "xdg-open ${ORRBIT_HOME}"

  echo "Desktop launchers created."
}

install_management_commands() {
  local bin_dir="/usr/local/bin"
  local tmp
  tmp="$(mktemp)"
  cat >"$tmp" <<'WRAPPER'
#!/usr/bin/env bash
set -euo pipefail
ORRBIT_HOME="${ORRBIT_HOME:-/home/laxyny/orrbit}"
APP_DIR="${ORRBIT_APP_DIR:-$ORRBIT_HOME/app}"
COMPOSE_DIR="$APP_DIR/deploy/raspberry"
ENV_FILE="${ORRBIT_CONFIG_DIR:-$ORRBIT_HOME/config}/.env"
compose() {
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_DIR/docker-compose.raspberry.yml" "$@"
}
WRAPPER

  sudo tee "$bin_dir/orrbit-start" >/dev/null <<EOF
$(cat "$tmp")
compose up -d
echo "Orrbit started."
EOF
  sudo tee "$bin_dir/orrbit-stop" >/dev/null <<EOF
$(cat "$tmp")
compose stop
echo "Orrbit stopped (data preserved)."
EOF
  sudo tee "$bin_dir/orrbit-restart" >/dev/null <<EOF
$(cat "$tmp")
compose restart
sleep 5
curl -fsS http://127.0.0.1:4000/health || echo "Warning: health check failed"
EOF
  sudo tee "$bin_dir/orrbit-status" >/dev/null <<EOF
$(cat "$tmp")
compose ps
echo
curl -fsS http://127.0.0.1:4000/health 2>/dev/null || echo "API health: unreachable"
EOF
  sudo tee "$bin_dir/orrbit-logs" >/dev/null <<EOF
$(cat "$tmp")
compose logs --tail=200 api
EOF
  sudo tee "$bin_dir/orrbit-update" >/dev/null <<EOF
$(cat "$tmp")
compose build api
compose up -d
EOF
  sudo tee "$bin_dir/orrbit-backup" >/dev/null <<EOF
#!/usr/bin/env bash
set -euo pipefail
ORRBIT_HOME="${ORRBIT_HOME:-/home/laxyny/orrbit}"
exec "\$ORRBIT_HOME/app/deploy/raspberry/scripts/backup-rpi.sh" "\$@"
EOF
  sudo tee "$bin_dir/orrbit-health" >/dev/null <<EOF
#!/usr/bin/env bash
set -euo pipefail
curl -fsS http://127.0.0.1:4000/health
echo
EOF

  sudo chmod +x "$bin_dir"/orrbit-*
  rm -f "$tmp"
  echo "Management commands installed in $bin_dir."
}

setup_systemd() {
  sudo tee /etc/systemd/system/orrbit.service >/dev/null <<EOF
[Unit]
Description=Orrbit Server
Requires=docker.service
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
RemainAfterExit=yes
User=${ORRBIT_USER}
Group=${ORRBIT_USER}
WorkingDirectory=${COMPOSE_DIR}
Environment=ORRBIT_HOME=${ORRBIT_HOME}
Environment=ORRBIT_DATA_DIR=${ORRBIT_HOME}/data
Environment=ORRBIT_CONFIG_DIR=${ORRBIT_HOME}/config
ExecStart=/usr/bin/docker compose --env-file ${ENV_FILE} -f ${COMPOSE_FILE} up -d
ExecStop=/usr/bin/docker compose --env-file ${ENV_FILE} -f ${COMPOSE_FILE} stop
TimeoutStartSec=300

[Install]
WantedBy=multi-user.target
EOF

  sudo systemctl daemon-reload
  sudo systemctl enable orrbit.service
  sudo systemctl start orrbit.service
  echo "systemd orrbit.service enabled and started."
  systemctl is-enabled orrbit.service
  systemctl is-active orrbit.service
}

[[ -d "$COMPOSE_DIR" ]] || { echo "Missing compose dir: $COMPOSE_DIR" >&2; exit 1; }
[[ -f "$ENV_FILE" ]] || { echo "Missing env file: $ENV_FILE" >&2; exit 1; }

setup_desktop
install_management_commands
setup_systemd
