# Local update development

Test the full update path without a production update server.

## Prerequisites

- Node.js 20+
- Docker Compose for Postgres, Redis, and API (optional but recommended for health checks)
- `.env` configured with update worker variables (see `.env.example`)

## 1. Start infrastructure

```bash
npm run db:up
npm run dev:api
```

In separate terminals:

```bash
npm run dev:updater
npm run update:server
```

## 2. Build a sample release package

```bash
# Edit updates/sample/VERSION and install-plan.json for your target version first
npm run update:build -- 0.1.1
npm run update:hash -- 0.1.1
```

For HTTP manifest testing, set in `.env`:

```
UPDATE_MANIFEST_SOURCE=http
UPDATE_MANIFEST_URL=http://127.0.0.1:4099/manifest.json
```

Restart the update worker after changing manifest source.

## 3. Test from the UI

1. Start the desktop app: `npm run dev:desktop`
2. Log in as a workspace owner (e.g. demo user)
3. Open **Settings → Application → Application updates**
4. Click **Check for updates**
5. Review release notes, then **Install update**

## 4. Test via API (optional)

```bash
# Obtain an access token via login, then:
curl -H "Authorization: Bearer $TOKEN" -X POST http://localhost:4000/api/updates/check?force=true
curl -H "Authorization: Bearer $TOKEN" -X POST http://localhost:4000/api/updates/install \
  -H "Content-Type: application/json" \
  -d '{"targetVersion":"0.1.1"}'
```

## Simulating a failed update

1. Stop the API before installing, or set `UPDATE_API_HEALTH_URL` to an unreachable URL.
2. Start an install from the UI.
3. Confirm automatic rollback restores the previous `VERSION` and history records the failure.

## Signature tooling (optional)

Generate a development key pair **outside the repository**:

```bash
openssl genpkey -algorithm ed25519 -out release.key
openssl pkey -in release.key -pubout -out updates/keys/release.pub
npm run update:sign -- 0.1.1 --key /path/to/release.key
```

Add the signature block to `updates/sample/manifest.json`. Never commit `release.key`.

## Mock update server

`scripts/update/mock-update-server.ts` serves:

- `GET /manifest.json`
- `GET /packages/<filename>`

Default port: **4099** (override with `MOCK_UPDATE_PORT`).
