# Orrbit Raspberry Pi deployment

Self-host the Orrbit API, PostgreSQL, Redis, and uploaded media on a Raspberry Pi on your LAN. Your PC keeps the existing local Docker development stack unchanged.

## Architecture

```txt
LAN devices (Electron desktop)
        |
        | HTTP + WebSocket :4000
        v
+------------------+
|  Orrbit API      |  (Docker, port 4000 published to LAN)
+--------+---------+
         | internal Docker network only
    +----+----+
    |         |
    v         v
 Postgres   Redis
    |
    +-- persistent volume: ~/orrbit/data/postgres
Redis -- persistent volume: ~/orrbit/data/redis
Uploads -- bind mount: ~/orrbit/data/uploads
```

PostgreSQL and Redis are **not** exposed to the LAN. Only the API port (default `4000`) is published.

## Prerequisites

- Raspberry Pi on the same network (default host: `192.168.1.21`)
- SSH user: `laxyny`
- Docker + Docker Compose v2 on the Pi
- Git Bash (Windows) or bash (macOS/Linux) on your development PC
- `rsync` and `curl` on your development PC

## Two environments

| Mode | Desktop command | API target |
|------|-----------------|------------|
| Local PC | `npm run dev:local` | `http://localhost:4000` |
| Raspberry Pi | `npm run dev:rpi` | `http://192.168.1.21:4000` |

### First-time desktop setup

```bash
cp .env.local.example .env.local
cp .env.raspberry.example .env.raspberry.local
```

Edit `.env.raspberry.local` if your Pi IP changes.

Local API stack (unchanged):

```bash
npm run up          # or npm run db:up + npm run dev:api
npm run dev:local   # Electron → localhost
```

Raspberry Pi backend:

```bash
npm run dev:rpi     # Electron → Pi (does not start a local API)
```

In development mode, a small **Backend: Local / Raspberry Pi** indicator appears in the bottom-right corner.

## Phase 1 — SSH key (one-time)

Generate a dedicated deploy key (already created if you ran setup):

```powershell
ssh-keygen -t ed25519 -f $env:USERPROFILE\.ssh\id_ed25519_orrbit -N '""' -C orrbit-rpi-deploy
```

Install the public key on the Pi (enter the SSH password when prompted — it is **not** stored):

```bash
npm run rpi:ssh-key
```

Verify:

```bash
ssh -i ~/.ssh/id_ed25519_orrbit laxyny@192.168.1.21 echo ok
```

### Disable password login later (optional)

On the Pi, after confirming key login works:

```bash
sudo nano /etc/ssh/sshd_config
# Set PasswordAuthentication no
sudo systemctl restart ssh
```

## Phase 2 — Audit the Pi

Read-only audit (no changes):

```bash
npm run rpi:audit
```

## Phase 3 — Bootstrap the Pi

Creates directories, generates `/home/laxyny/orrbit/config/.env` (once), verifies Docker:

```bash
npm run rpi:bootstrap
```

Remote layout:

```txt
/home/laxyny/orrbit/
  app/              # git/rsync checkout (read-only deploy artifact)
  config/.env       # secrets (chmod 600, not in Git)
  data/
    postgres/
    redis/
    uploads/
    backups/
  logs/
```

## Phase 4 — Deploy

Syncs code from your PC and starts containers:

```bash
npm run rpi:deploy
```

Verify from your PC:

```bash
curl http://192.168.1.21:4000/health
npm run rpi:healthcheck
```

Expected health response:

```json
{
  "status": "ok",
  "database": "connected",
  "redis": "connected",
  "storage": "available"
}
```

### Optional seed (explicit, idempotent)

```bash
ssh -i ~/.ssh/id_ed25519_orrbit laxyny@192.168.1.21 \
  'docker exec orrbit-rpi-api npx tsx prisma/seed.ts'
```

## Operations

| Task | Command |
|------|---------|
| Status | `npm run rpi:status` |
| Logs | `npm run rpi:logs` |
| Restart | `npm run rpi:restart` |
| Stop (keep data) | `npm run rpi:stop` |
| Update | `npm run rpi:update` |
| Backup | `npm run rpi:backup` |
| Health | `npm run rpi:healthcheck` |

Backups are stored at `/home/laxyny/orrbit/data/backups/<timestamp>/` (Postgres dump + uploads archive). `.env` is excluded by default.

Restore (destructive — requires typing `RESTORE` on the Pi):

```bash
ssh -i ~/.ssh/id_ed25519_orrbit laxyny@192.168.1.21 \
  'bash /home/laxyny/orrbit/app/deploy/raspberry/scripts/restore-rpi.sh /home/laxyny/orrbit/data/backups/<timestamp>'
```

## Environment variables

| File | Purpose |
|------|---------|
| `.env` | Local PC API (unchanged) |
| `.env.local` | Desktop → localhost |
| `.env.raspberry.local` | Desktop → Pi |
| `deploy/raspberry/.env.example` | Pi deployment template |
| `/home/laxyny/orrbit/config/.env` | Real Pi secrets (remote only) |

Important Pi settings:

- `PUBLIC_BASE_URL=http://192.168.1.21:4000` — media URLs for LAN clients
- `ORRBIT_SELF_HOSTED=true` — allows LAN deployment without SMTP
- `CORS_ORIGIN=http://localhost:5173` — Electron dev renderer origin

## Changing the Pi IP

1. Update `.env.raspberry.local` (`VITE_API_URL`, `VITE_SOCKET_URL`)
2. Update `PUBLIC_BASE_URL` and `APP_BASE_URL` in `/home/laxyny/orrbit/config/.env`
3. Restart: `npm run rpi:restart`

## Rotating secrets

1. Stop services: `npm run rpi:stop`
2. Edit `/home/laxyny/orrbit/config/.env` on the Pi
3. Update `POSTGRES_PASSWORD` / `REDIS_PASSWORD` only with a coordinated DB/Redis reset (not automated — avoids silent data loss)
4. For JWT/encryption rotation, plan a maintenance window and re-login all clients

## Migrating local data (optional, manual)

Not run automatically. When you explicitly want to copy local dev data:

```bash
# Export local DB (from PC while local postgres is running on 5433)
pg_dump -h localhost -p 5433 -U orrbit orrbit | gzip > orrbit-local.sql.gz

# Copy to Pi and restore (will overwrite Pi DB)
scp -i ~/.ssh/id_ed25519_orrbit orrbit-local.sql.gz laxyny@192.168.1.21:/home/laxyny/orrbit/data/backups/
# Then restore using restore-rpi.sh or manual psql import
```

Copy uploads separately with `rsync` if needed.

## Two-device test checklist

On PC A:

```bash
npm run dev:rpi
```

1. Register or log in
2. Create/join workspace and channel
3. Send messages, reactions, thread replies
4. Upload avatar / internal GIF

On PC B (same LAN):

```bash
npm run dev:rpi
```

5. Log in as another user
6. Confirm realtime messages and presence
7. Confirm media URLs use `192.168.1.21`, not `localhost`
8. Disconnect Wi‑Fi briefly — Socket.IO should reconnect

## Troubleshooting

| Symptom | Check |
|---------|-------|
| SSH fails | `npm run rpi:ssh-key`, verify Pi IP |
| API unhealthy | `npm run rpi:logs` |
| Desktop still hits localhost | Confirm `.env.raspberry.local` exists; use `npm run dev:rpi` |
| Media 404 | `PUBLIC_BASE_URL` on Pi must be LAN IP |
| Build slow on Pi | Build happens on Pi; ensure adequate free disk and RAM |

## Safe removal

```bash
npm run rpi:stop
ssh -i ~/.ssh/id_ed25519_orrbit laxyny@192.168.1.21 'docker compose -f /home/laxyny/orrbit/app/deploy/raspberry/docker-compose.raspberry.yml down'
# To delete data (destructive):
# rm -rf /home/laxyny/orrbit/data
```

## Security notes

- Do not commit `.env`, `.env.raspberry.local`, or SSH private keys
- Do not expose PostgreSQL/Redis to the internet
- Do not configure port forwarding for this LAN test setup
- Public deployment would require HTTPS, reverse proxy, and stronger secret management

## GitHub / secrets checklist

Before pushing:

- `.env` files are gitignored
- `deploy/raspberry/.env.example` uses placeholders only
- No passwords in scripts or documentation
- If secrets were ever committed, rotate them and consider `git filter-repo` (not run automatically)
