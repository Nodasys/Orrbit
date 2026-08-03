# Instance configuration

The Electron main process owns the persisted instance configuration
(`instance-connection.json` in `userData`) and exposes it to the renderer only
through the narrow `window.orrbit.instance` IPC API. Everything the renderer
sends back is re-validated by `repairInstanceConnectionSettings()` in
`apps/desktop/src/main/instance-connection-core.ts`.

## Schema (version 2)

```json
{
  "schemaVersion": 2,
  "activeInstanceId": "…",
  "instances": [
    {
      "id": "…",
      "baseUrl": "https://…",
      "apiBaseUrl": "https://…/api",
      "instanceName": "…",
      "isLocal": false,
      "origin": "user | default | legacy",
      "lastConnectedAt": "ISO-8601 | null"
    }
  ]
}
```

`origin` records how an instance entered the configuration:

- `user` — explicitly selected through the connect UI. The only origin allowed
  to keep a **loopback** (`localhost`, `127.*`, `::1`) instance active in a
  packaged build.
- `default` — silently adopted from the packaged build default
  (`VITE_API_URL`, falling back to the official instance).
- `legacy` — imported from a schema v1 file that predates origin tracking.

## Effective precedence

1. A valid, explicitly user-selected instance (`origin: "user"`).
2. A migrated legacy or default instance, **unless** it is loopback in a
   packaged build (then it is demoted, never deleted).
3. The packaged production default (adopted only when no instances exist, and
   never when the compiled default itself is loopback in a production build).
4. Development-only: any instance, including localhost, is allowed.
5. There is **no** implicit localhost fallback in packaged builds. If nothing
   valid remains, the welcome / connect screen opens.

## Repair and migration guarantees

- Schema v1 files are upgraded in place; the original file is preserved as
  `instance-connection.json.backup` before the rewrite.
- Unparseable JSON is preserved as `instance-connection.json.corrupt` and the
  app continues with defaults — startup is never permanently blocked.
- Instances with invalid URLs are dropped from the active list (recorded in
  the repair log; the original file survives in the backup).
- Repair is deterministic and idempotent; demotion keeps the entry in the
  saved list so an explicit re-selection is one click away.
- An explicitly cleared selection (`activeInstanceId: null` from
  "Use another instance") survives restarts.

## Diagnostics

Each boot logs (secret-free):

- `instance-config-loaded` — schema version, instance count, active origin,
  active host kind (`loopback` / `private` / `public`), active hostname.
- `instance-config-repaired` — upgrade flag plus one record per repair
  (`loopback_demoted`, `invalid_url`) with instance id, hostname and origin.
- `instance-config-corrupt` — the stored file could not be parsed.

## Development isolation

Development runs (`electron-vite dev`) use `%APPDATA%/Orrbit-Dev`; packaged
builds use `%APPDATA%/Orrbit` (`apps/desktop/src/main/user-data-path.ts`).
A dev session pointed at a local API can therefore never poison the packaged
application's configuration or session vault — the root cause of the 0.1.4
"localhost startup loop" on machines that had run development builds.
