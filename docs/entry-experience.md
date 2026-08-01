# Orrbit entry experience

## Purpose

Orrbit uses one entry flow for instance selection, installation, authentication,
invitation hand-off, recovery, and onboarding. Instance installation remains
separate from ordinary account registration:

- an unconfigured instance can open only the installation wizard;
- a configured instance can open only authentication and recovery routes;
- an unreachable configured instance remains a connection-recovery state and is
  never treated as unconfigured.

## Startup authority

`useStartupStore` owns the selected instance, public bootstrap response, session
restoration result, pending validated deep link, startup phase, and resulting
route. Duplicate initialization calls share one in-flight operation. The route is
derived from authoritative backend state rather than renderer local storage.

The startup coordinator assigns a monotonic attempt ID and operation ID, cancels
replaced attempts, and ignores stale completion handlers. Each bounded operation
records a privacy-safe call site, transport, destination hostname, endpoint
category, outcome, duration, timeout, or cancellation reason. Local retry
eligibility is derived from the normalized instance hostname rather than trusting
legacy `isLocal` profile metadata.

Packaged startup records privacy-safe stage events for configuration loading,
server checking, compatibility, session restoration, account loading, local data
preparation, workspace loading, real-time connection, synchronization, and shell
mount. IPC stages are bounded to 5 seconds, account/session network work to 20–25
seconds, and local instance detection to a 45-second overall deadline. Socket.IO
starts only after the authenticated shell is available; a delayed real-time
connection degrades and retries independently instead of blocking the HTTP-ready
interface. A timeout or exception invalidates the active attempt and opens the
recovery view; it can never leave the loading route active indefinitely. The
recovery view reuses the existing rotating diagnostics, safe-mode restart, and
disposable-cache repair paths and never clears sessions, drafts, the outbox, or
account data implicitly.

```mermaid
flowchart LR
  Instance[Selected instance] --> Probe[Public bootstrap probe]
  Probe --> Startup[Startup store]
  Session[OS-protected session] --> Startup
  Link[Validated orrbit link] --> Startup
  Startup --> Connect
  Startup --> Setup
  Startup --> Login
  Startup --> Register
  Startup --> Recovery
  Startup --> Invitation
  Startup --> Onboarding
  Startup --> App
```

The first installation owner receives a normal session, persisted through
Electron `safeStorage`, before setup continues. Applying setup immediately moves
the renderer to backend-reported validation and polling. Validation failures
include a code, correction step, retryability, and diagnostic reference.

## Public instance bootstrap

`GET /api/instance/bootstrap` exposes only safe routing capabilities:

- stable instance identity and display name;
- configured/setup state and compatibility version;
- registration policy;
- whether email verification and password recovery are genuinely available.

SMTP credentials and internal service configuration are never returned.

## Registration and account lifecycle

The instance registration policy is `open`, `invitation_only`,
`approval_required`, or `disabled`. Existing installations migrate to `open`.
The API enforces this policy; hiding a renderer button is not authorization.

Account states are:

`pending_verification → pending_approval|active → disabled|locked|deletion_pending|deleted`

Registration creates the user, canonical identity, member role, operation
record, versioned terms acceptance, and immediately applicable invitation
membership in one serializable transaction. A caller-provided operation key
makes retries idempotent. Database unique constraints remain authoritative.

Operators with `manage.users` can change registration policy and approve pending
accounts. Disabling, deleting, or resetting an account revokes its sessions.

## Verification and recovery

Verification and password-reset tokens are random, stored only as SHA-256
hashes, expiring, and single-use. Verification is idempotent for a consumed link.
Resends have both IP limits and a per-account cooldown.

An instance without a working SMTP configuration advertises verification and
recovery as unavailable. It does not claim that mail was sent. Open registration
can still create an active self-hosted account without falsely marking its email
as verified.

Password-recovery requests use a neutral response for known and unknown
addresses. A successful reset revokes every refresh token and user session.

## Invitations

Invitation preview is safe before authentication and exposes only workspace
display information and validity. The opaque invitation token remains in memory
through login or registration and is never stored in renderer local storage.
Acceptance is idempotent through workspace membership and
`WorkspaceInviteAcceptance`.

The copied share link is:

```text
https://<instance-host>/invite/<code>
```

The public page uses no third-party resources, analytics, or token-bearing
referrers. It applies no-store, no-referrer, nosniff, and a restrictive content
security policy, shows only the safe preview, and opens:

```text
orrbit://invite/<code>?instance=https%3A%2F%2F<instance-host>
```

The optional `instance` value is validated as HTTPS (or localhost for
development). Duplicate parameters, fragments, unexpected query parameters,
unsafe schemes, and malformed codes fail closed.

Cold-start and second-instance protocol activations use the same validated
pending invitation state. Logged-out users retain it through login or
registration. A link for another instance is never previewed or accepted
against the current API: the UI names the target host and requires an explicit
instance switch. Successful acceptance refreshes workspaces and selects the
joined workspace immediately. Invalid, expired, revoked, and exhausted links
use generic failure text; invitation codes are redacted from application and
API logs.

## Deep-link security

Electron owns the `orrbit://` protocol. Only these authentication actions and
bounded application commands are accepted:

- `verify-email`
- `confirm-email-change`
- `reset-password`
- `invitation`
- `invite/<code>` with an optional validated `instance`

Tokens must match the opaque base64url-style format. Unknown actions, protocols,
malformed tokens, and arbitrary navigation are rejected. A single-instance lock
forwards links to the running app. The preload exposes only a typed pending-link
read and subscription; it exposes no generic navigation or command API.

## Sessions and connectivity

New access tokens contain a session identifier. API authentication confirms that
the session and account are active, so revocation takes effect immediately.
Refresh tokens are claimed atomically before rotation, preventing concurrent
reuse. The desktop serializes concurrent refresh attempts.

Only definitive authentication failures clear the saved session. Network
failures and server 5xx responses retain the session and enter connection
recovery. Logout clears account-scoped stores and socket state while retaining
the selected instance.

## Entry UI and onboarding

`views/entry` provides one themed shell and focused login, registration,
verification, recovery, invitation, and onboarding views. It uses semantic
theme tokens, English/French translations, keyboard-readable fields, live
errors, heading focus restoration, reduced-motion-compatible static artwork,
and container-scoped vertical scrolling with no page-level horizontal overflow.

Onboarding version 1 is server-persisted and optional:

1. display identity;
2. notification permission, requested only after a user action;
3. optional workspace creation.

Invitation users accept the target workspace before onboarding. Returning users
with the completed version never replay it.

## Migration

`20260722113000_entry_experience_foundations` adds:

- account and registration-policy enums;
- account/onboarding fields;
- registration operation records;
- hashed password-reset tokens;
- invitation acceptance records;
- consumed verification-token state.

`20260722120000_entry_terms_acceptance` records when and against which terms
version an account was registered.

The migration was applied from an empty database through the complete migration
chain and then applied to the local development instance.

## Verification commands

```text
npx prisma validate --schema apps/api/prisma/schema.prisma
npx prisma migrate deploy --schema apps/api/prisma/schema.prisma
npm run build:shared
npm run build --workspace @orrbit/api
npm run typecheck --workspace @orrbit/desktop
npm run build --workspace @orrbit/desktop
npm run test:startup-routing
npm run test:invites
node --import tsx --test --test-force-exit apps/api/src/tests/entry-auth.integration.test.ts
node --import tsx --test --test-force-exit apps/api/src/tests/installation.integration.test.ts
```

Browser-assisted checks cover live registration through onboarding, returning
login, heading focus restoration, semantic field labels, reduced motion, a
360×640 viewport, and horizontal-overflow detection. Startup made one public
bootstrap request in that flow. The production renderer output measured
3,190.99 kB for the main JavaScript asset plus lazy settings assets; this is a
bundle baseline, not an Electron process RSS measurement.
