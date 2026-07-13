# Raspberry Pi deployment

Orrbit on a Raspberry Pi uses Docker Compose for application services and a host-level update worker.

## Layout

```
/home/orrbit/orrbit/          # Git checkout or release directory
  docker-compose.yml
  .env
  VERSION
  data/update/                # Update worker state (persisted)
  deploy/pi/                  # Operational scripts
```

## Initial setup

```bash
# As the orrbit user
cd ~/orrbit
cp .env.example .env
# Edit secrets, DATABASE_URL, UPDATER_INTERNAL_TOKEN, etc.
chmod +x deploy/pi/*.sh
./deploy/pi/deploy.sh
```

## Scripts

| Script | Purpose |
|--------|---------|
| `deploy.sh` | Build/start Compose, install systemd units, health check |
| `backup.sh [id]` | Create pre-update backup archive |
| `restore.sh <id>` | Restore from backup and restart |
| `restart.sh` | `docker compose up -d` + health check |
| `health-check.sh` | Verify API health endpoints |

## Systemd units

- **`orrbit-updater.service`** — runs the update worker on the host (`npm run dev:updater` or production start command)
- **`orrbit-update-restart.path`** — watches `data/update/state/restart-requested.json`
- **`orrbit-update-restart.service`** — runs `deploy/pi/restart.sh`

Edit `%h/orrbit` paths in the unit files if Orrbit is installed elsewhere.

## Permissions

- Run Orrbit and deployment scripts as a dedicated non-root user
- `data/update/lock` should not be world-writable
- The update worker binds to `127.0.0.1` only
- Use `sudo` only for installing systemd units in `deploy.sh`

## Docker Compose services

- `postgres`, `redis`, `api` — core application
- `update-worker` — optional Compose service (alternative to host systemd worker)

When using the Compose update worker, set `UPDATER_BASE_URL=http://update-worker:4001` in the API environment.
