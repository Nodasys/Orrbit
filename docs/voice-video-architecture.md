# Orrbit voice and video architecture

Status: approved implementation plan for Orrbit 0.2.0. Capacity and difficult-network
claims remain provisional until the packaged multi-client acceptance matrix passes.

## Boundaries

Orrbit uses self-hosted LiveKit Server `v1.13.5`, `livekit-server-sdk` `2.17.0`,
and `livekit-client` `2.21.0`. The Orrbit API remains authoritative for workspace,
channel, DM, permission, moderation, call, and token decisions. LiveKit owns signaling,
SFU media transport, ICE/TURN, active-speaker events, subscriptions, quality adaptation,
and reconnect. The desktop owns capture, device choices, local playback, presentation,
push-to-talk, mute/deafen UX, and cleanup.

Live media never travels through Socket.IO, PostgreSQL, the upload/media system, or
application Redis. Orrbit does not deploy LiveKit Egress or recording. Durable storage is
limited to channel/call configuration, coarse call lifecycle metadata, and moderation
audit events. Speaking, quality, track, and participant presence are ephemeral.

Voice and video are encrypted in transit and routed through the Orrbit media server.
End-to-end encryption is not currently available. This work does not change Orrbit's
message E2EE foundation.

## Production flow

1. The authenticated desktop requests a workspace-channel or DM-call join from Orrbit.
2. The API validates active membership, channel visibility, blocks, durable moderation
   state, capacity, and every required workspace permission.
3. The API generates the opaque room name and a room-scoped participant token with a
   five-minute expiry. The renderer never chooses a room name and never receives the
   LiveKit API secret.
4. The desktop connects its one canonical media session to the public WebSocket endpoint.
5. LiveKit webhooks update Redis-backed voice presence and notify existing Orrbit user or
   workspace Socket.IO rooms. Reconciliation after API restart queries LiveKit rather than
   writing speaking events to PostgreSQL.

Workspace rooms use an opaque per-channel media ID. DM rooms use an explicit random call
ID. LiveKit participant identity is the Orrbit user UUID; display names and avatars are
safe metadata only. `roomCreate`, room administration, hidden-track publication, and data
publication are not granted to participants.

## Ports and routing

| Port | Protocol | Owner | Exposure | Purpose |
|---|---|---|---|---|
| 80 | TCP | Caddy | public | ACME and HTTPS redirect |
| 443 | TCP | Caddy | public | Orrbit API, updates, and `/rtc` WebSocket TLS |
| 443 | UDP | LiveKit | public | embedded TURN/UDP; Caddy HTTP/3 is disabled |
| 5349 | TCP | LiveKit | public | embedded TURN/TLS using the Orrbit certificate |
| 7881 | TCP | LiveKit | public | encrypted ICE/TCP fallback |
| 7882-7892 | UDP | LiveKit | public | Shared ICE/UDP mux pool (one socket per vCPU minimum) |
| 7880 | TCP | LiveKit | host/private | signaling and RoomService; only Caddy/API may reach it |
| 6380 | TCP | media Redis | loopback/private | LiveKit coordination |
| 6789 | TCP | LiveKit | host/private | Prometheus metrics |
| 4000 | TCP | Orrbit API | loopback + Docker/private | local LiveKit webhook delivery |

Caddy forwards only `/rtc*` to LiveKit. It does not proxy LiveKit RoomService/Twirp admin
routes. The API reaches port 7880 only through Orrbit's dedicated application bridge; UFW
binds the allow rule to that bridge interface and rejects other ingress. PostgreSQL,
application Redis, media Redis, metrics, and LiveKit port 7880 remain private. The Contabo
provider firewall must match the public rows above before acceptance; it was not accessible
through SSH during the read-only audit.

TURN/TLS on TCP 5349 and TURN/UDP on UDP 443 cover most difficult networks while keeping
the existing TCP 443 HTTPS endpoint intact. A network that permits only outbound TCP 443
cannot use the current TURN/TLS listener. Moving TURN/TLS to TCP 443 requires a second
DNS/SNI name plus a layer-4 TLS router (or a second public IP). Orrbit will not claim that
case until that infrastructure exists and is tested.

## VPS baseline and capacity gate

The 2026-08-03 read-only audit found 4 AMD EPYC vCPUs, 7.8 GiB RAM, no swap, a 96 GiB
volume with 82 GiB free, public IPv4 and IPv6, and a healthy five-container Orrbit stack.
The existing containers used about 447 MiB at idle; Redis held 1.46 MiB. External health
latency from the release workstation was 301 ms. The virtual NIC did not report a link
speed. Recent protected backups were present, including two created immediately before the
current production deployment.

The release target is eight simultaneous audio participants, four cameras, and two screen
shares while API/message health remains within the existing reliability budget. This is a
test gate, not a claim. If CPU or measured egress is the bottleneck, 0.2.0 Stable is blocked
until LiveKit moves to a second host or a truthful lower limit is explicitly accepted.

## Security and operations

LiveKit keys and the media-Redis password are generated on and remain on the VPS in the
root-owned Orrbit configuration directory. Repository files contain placeholders only.
Participant tokens are short-lived, room-scoped, permission-minimal, never persisted, and
redacted from logs. Moderator mute/deafen/disconnect/move uses the backend and LiveKit
RoomService; durable state prevents immediate token reissuance after removal or permission
loss.

LiveKit and media Redis have pinned images, health checks, restart policies, memory/CPU
limits, JSON log rotation, private metrics, condition-based deployment checks, and explicit
deploy/status/log/health/restart/rollback commands. Media state is ephemeral and excluded
from backups. Database and configuration backups remain handled by the existing Orrbit
deployment lifecycle.
