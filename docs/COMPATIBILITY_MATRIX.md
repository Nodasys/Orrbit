# E2EE foundation compatibility matrix

Status: automated foundation coverage complete; no production E2EE route
exists.

| Client fixture | Current server-readable conversation | Future E2EE conversation or send | Result |
|---|---|---|---|
| Pre-security-mode client, no capability headers | Allowed on existing/current `SERVER_ENCRYPTED` routes | Rejected; it cannot meet E2EE capabilities | Safe legacy compatibility |
| Server-encrypted-only client | Allowed on `SERVER_ENCRYPTED` | Upgrade required | Safe legacy compatibility |
| Foundation-aware current client | Allowed on `SERVER_ENCRYPTED` | Still blocked because no reviewed protocol is installed | Foundation only |
| Missing device-registry capability | Allowed on `SERVER_ENCRYPTED` | Rejected | Fail closed |
| Malformed/future capability set | Allowed only where the ordinary authenticated API is compatible | Rejected | Fail closed |
| Unknown security mode | Parser and routing reject it | Rejected | Fail closed |
| Expired desktop capability snapshot | Ordinary authentication remains independent | E2EE eligibility is not reused from the expired snapshot | Refetch required |

## Invariants

- Authentication never implies cryptographic-device approval.
- Renderer-provided readiness or feature booleans are ignored.
- Feature flags cannot supply a missing protocol, registry, directory version,
  or server readiness gate.
- An E2EE request is never transformed into a legacy send.
- Existing and newly created ordinary DMs remain `SERVER_ENCRYPTED`.
- Old clients can keep using supported legacy routes; they cannot interpret a
  future mode as ordinary plaintext.

## Automated evidence

```text
npm run test:compatibility
```

The suite covers versionless legacy behavior, explicit server-encrypted
clients, missing registry support, malformed/unknown modes, expired desktop
capability metadata, authoritative routing, and renderer-boolean bypass
attempts.

Capability metadata is not held in a long-lived server cache. The desktop
snapshot has an expiry contract and is tested. Authentication expiry and
session revocation remain separate controls.
