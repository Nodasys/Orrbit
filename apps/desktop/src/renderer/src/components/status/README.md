# System Status

User-facing availability page for the connected Orrbit instance.

## Status vs Diagnostics

| | System Status | Diagnostics |
|---|---|---|
| Audience | Everyone | Troubleshooting |
| Content | Capability health, incidents, history | API/socket state, cache, tech copy |
| Infrastructure | Never shown | Local machine details OK |

## Architecture

- **Normalized model**: `PublicStatusDTO` in `@orrbit/shared` (`types/status-dto.ts`).
- **Providers** (desktop): `RemoteInstanceStatusProvider` (default), optional `CentralOrrbitStatusProvider` via `VITE_ORRBIT_STATUS_FEED_URL`, `MockStatusProvider` (dev only).
- **API**: `GET /api/status?days=` — public, sanitized, no secrets.
- **Aggregation**: `mapHealthToComponents` + incidents/maintenance → capability rows → `aggregateOverallStatus`.
- **History**: `StatusDailySummary` daily rows; missing days = `no_data` (never shown as 100% uptime).
- **Realtime**: `status.updated` → client soft-refetch; page also polls every 90s while open.

## Capabilities

messaging · notifications · synchronization · search · accounts · workspaces

## Aggregation rules

| Signal | Capability impact | Global impact | Auto-incident? |
|---|---|---|---|
| Application + data healthy | All operational | Operational | No |
| Cache degraded, core OK | Notifications/sync delayed; search degraded | Minor disruption | No |
| Core unhealthy | Messaging/accounts/workspaces unavailable | Partial or major outage | No |
| Active human incident | Affected caps delayed/degraded | ≥ Minor disruption | Human-authored |
| Maintenance in progress | Affected caps under maintenance | Maintenance | Human-authored |
| Status fetch failed | Keep last data / unknown | Unknown (not major outage) | No |
| Device offline / local disconnect | Banner only | Does not claim global outage | No |

## Global status wording

- Operational → “All systems operational”
- Minor disruption → delays / partial degradation
- Partial outage → some capabilities unavailable
- Major outage → majority unavailable
- Maintenance → planned window active/imminent (±1h scheduled)
- Unknown → could not check (neutral)

## Incident lifecycle

Investigating → Identified → Fix in progress → Monitoring → Resolved

## Maintenance lifecycle

Scheduled → In progress → Completed | Cancelled

Scheduled maintenance affects overall status when `in_progress`, or scheduled within ±1 hour of now.

## Permissions

- `view.status_management`
- `manage.status_incidents`
- `manage.status_maintenance`

Management UI is a separate panel on System Status (operators only), not mixed into the public summary card.

## Public endpoint rules

No secrets, DB/Redis/Docker names, ports, stack traces, URLs, or user data. Operator text is plain-text sanitized (`<>` stripped).

## Hosting modes

- Self-hosted / local instance → “Status for this Orrbit instance” (`status.context.selfHosted` / `local`)
- Central hosting flag → “Hosted Orrbit service” (`status.context.central`)
- Never hardcodes a future central status host; optional feed URL only.

## History & uptime

- Default period: 30 days (7 / 90 selectable)
- Uptime % only when ≥7 days have `hasMonitoringCoverage`
- Unknown / no-data days are never counted as operational

## Adding a capability

1. Add id to `STATUS_CAPABILITIES` in `@orrbit/shared`.
2. Map health/incident signals in aggregation.
3. Add i18n under `status.capabilities.*`.
4. Never expose the underlying infrastructure.

## Dev mock

In development, use the mock scenario buttons on the System Status page (or `localStorage.orrbit.status.mock`). Never shipped as production status.

## Migration

`apps/api/prisma/migrations/20260722090000_system_status`

Apply with your usual Prisma migrate flow before relying on incidents/history persistence.
