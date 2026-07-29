# Orrbit end-to-end encryption architecture and threat model

**Status:** primary architecture reference; non-cryptographic foundation in
progress; not a production protocol specification

**Codebase reviewed:** `acb97c7` (`VERSION` 0.1.1)

**Date:** 2026-07-29

**Decision owner:** Orrbit maintainers, after independent cryptographic review

Implementation truth is tracked in
[E2EE_FOUNDATION_IMPLEMENTATION.md](./E2EE_FOUNDATION_IMPLEMENTATION.md),
[E2EE_READINESS.md](./E2EE_READINESS.md), and
[SECURITY_CAPABILITIES.md](./SECURITY_CAPABILITIES.md). Those documents must
remain conservative when planned architecture differs from running code.

> This document does not make Orrbit end-to-end encrypted. Orrbit currently uses
> server-side encryption at rest: the API can decrypt messages and media. Until a
> reviewed E2EE implementation ships, the product and documentation must continue
> to say that clearly.

## Decision

**Choose: postpone E2EE until specific foundations exist, then introduce it for
new direct DMs only.**

Do not retrofit E2EE into every existing Orrbit surface now. Keep workspace
channels, workflow conversations, and their media server-decryptable because
their current product contract includes server search, previews, media
processing, moderation, retention, and future automation. After the foundations
below are complete, create a separate, monotonic E2EE mode for newly created
one-to-one DMs. Do not silently convert an existing conversation and never fall
back from E2EE to plaintext or server-side encryption.

This is a hybrid destination:

- E2EE for new direct DMs, with small E2EE groups considered later.
- Existing server-side encryption at rest for workspace and workflow surfaces.
- Explicit UI and documentation for the security boundary of each conversation.

This gives Orrbit a tractable first security boundary without making claims the
rest of the product cannot satisfy. It also avoids inventing a protocol:
one-to-one messaging must use an established, reviewed asynchronous
multi-device protocol implementation; later group messaging should use
[MLS, RFC 9420](https://www.rfc-editor.org/rfc/rfc9420.html).

### Foundations required before an E2EE beta

1. A cryptographic device registry distinct from login sessions, including
   device revocation and authenticated device-list versioning.
2. A supported protocol library whose licensing, maintenance model, platform
   coverage, and native packaging have passed legal and engineering review.
3. An atomic, crash-safe client store for private protocol state and encrypted
   outbox records, isolated from the renderer as far as Electron permits.
4. New-device approval, safety-number or equivalent verification UX, device
   change warnings, and a documented key-directory threat.
5. Generic notifications and an enforced locked-screen privacy policy.
6. Local-only search for E2EE messages.
7. Client-side attachment transformation and encryption, with the loss of
   server malware scanning, extraction, transcoding, and global deduplication
   accepted by product owners.
8. A recovery decision and working recovery UX; password reset must not imply
   message recovery.
9. A monotonic conversation security mode, compatibility gates, and a migration
   UI that cannot downgrade invisibly.
10. Fault-injection, multi-device, interop, and security tests plus an
    independent cryptographic design and implementation review.

## What exists today

The present design has useful security controls, but its trust boundary is the
server.

- Passwords use Argon2id. Access tokens are short-lived JWTs; opaque refresh
  tokens are hashed, rotated, and tied to revocable `UserSession` records.
  TOTP, recovery codes, and password-reset flows are account controls, not
  cryptographic device controls.
- Channel messages, workflow conversation messages, DMs, message revisions,
  and legacy attachment bodies use AES-256-GCM under a server-held master key.
  The API decrypts content after authorization. This is encryption at rest, not
  E2EE.
- The desktop stores its refresh token and local cache/outbox files using
  Electron `safeStorage`. The renderer still necessarily receives plaintext to
  display it.
- DM membership, history cutoffs, message requests, blocking, delivery/read
  state, deletion, and reports are server-enforced. A removed member loses
  future server access but is not cryptographically excluded.
- Durable sync events contain routing information rather than message bodies,
  but sync `deviceId` values are client-generated cursors, not device keys.
- Server backups can contain the database, storage, configuration, and the
  material needed for the server to decrypt current content.

Several plaintext derivatives are especially important for migration:

- DM `searchText` and previous revision search text.
- Server-side notification previews of up to 280 characters.
- Link-preview URLs, domains, titles, descriptions, and images.
- Quotation snapshot excerpts, attachment captions, and server drafts.
- Workflow titles, descriptions, assignment, status, priority, and other
  operational metadata.
- Media MIME, dimensions, duration, checksums, thumbnails, document-extraction
  text, and preview excerpts.

The new media pipeline receives plaintext, scans it when antivirus is available,
uses Sharp/FFmpeg or document extractors, produces derived assets, and globally
deduplicates by SHA-256. S3 server-side encryption and local server storage do
not change this trust boundary.

The current implementation therefore supports a claim of server-side encryption
at rest, subject to key and backup operations. It does not support a claim that
the server, operator, database attacker, or storage attacker cannot read message
content.

## Security goals

For a conversation marked E2EE, a successful design should provide:

- Only currently authorized participant devices can decrypt new message bodies
  and attachment keys.
- A compromise of the delivery server, database, object store, cache, or backup
  does not reveal E2EE plaintext or private device keys.
- Unique evolving message keys provide forward secrecy. After an attacker loses
  access to a participant device, continued honest ratchet or group updates
  provide post-compromise recovery according to the selected protocol.
- An offline sender can initiate a conversation using published prekeys or key
  packages, and devices can tolerate bounded out-of-order delivery.
- Device additions and removals are visible to participants. Revoked devices do
  not receive future keys after the relevant session refresh or group epoch.
- The client detects invalid ciphertext, replay, missing state, and protocol
  version mismatch and fails closed.
- Conversation security mode and protocol version cannot be silently
  downgraded.
- Recovery, export, notification, report, and attachment behavior is accurately
  disclosed rather than presented as stronger than it is.

Availability is not an E2EE guarantee. The server may still delay, reorder,
drop, duplicate, or deny delivery. Deletion cannot recall plaintext, screenshots,
exports, or keys already held by an authorized recipient.

## Non-goals

The first E2EE phase will not:

- Encrypt workspace channels, workflow conversations, public profiles, or
  workspace operational metadata.
- Hide the complete social graph, traffic timing, IP addresses, message sizes,
  device directory, or all delivery metadata.
- Preserve server full-text search, server-generated link previews, media
  transformations, document extraction, content deduplication, or content-based
  automation for encrypted messages.
- Make an unlocked or compromised endpoint trustworthy, prevent an authorized
  recipient from copying content, or guarantee remote deletion.
- Give workspace administrators, instance operators, or server bots exceptional
  decryption access.
- Make password reset recover E2EE history, or silently escrow a recovery key.
- Design new ciphers, ratchets, group-key protocols, verification-code formats,
  searchable encryption, or metadata-hiding transport.
- Migrate legacy history, add E2EE groups, or support scheduled E2EE sends in the
  first direct-message release.

## Threat model

### Assets

- Message bodies, edits, draft text, quoted excerpts, reactions where encrypted,
  attachment plaintext, filenames, captions, thumbnails, and attachment keys.
- Long-term device identity keys, prekey private material, ratchet or MLS state,
  skipped message keys, local search indexes, recovery keys, and decrypted
  caches.
- Authentic membership and device lists, protocol versions, group epochs, and
  the mapping between accounts and cryptographic identities.
- Account credentials, refresh tokens, login sessions, and backup credentials.
- Metadata whose sensitivity is lower than content but still material:
  participants, device count, timing, IP addresses, sizes, delivery state, and
  social graph.

### Adversaries in scope

1. A passive database, Redis, object-storage, or backup reader.
2. A malicious or compromised Orrbit server/operator that records, modifies,
   reorders, drops, or equivocates about public keys and ciphertext.
3. A network attacker, including one able to intercept traffic before TLS is
   correctly established.
4. An attacker who compromises account credentials, a refresh token, email
   recovery, or the second-factor recovery path and tries to register a device.
5. A stolen device while locked or after OS login compromise.
6. A malicious same-user local process on the desktop.
7. A compromised renderer, dependency, update channel, or desktop build.
8. A former group member, revoked device, or participant removed from a
   conversation.
9. A malicious conversation participant who forwards, reports, records, or
   screenshots content.
10. Spam and abuse actors attempting unsolicited messages, large-envelope abuse,
   resource exhaustion, or malicious attachments.

### Explicit limitations

- E2EE does not protect plaintext on an unlocked, compromised endpoint.
- A renderer compromise can exfiltrate messages the user reads or composes even
  if long-term keys live in a separate process.
- OS keystores reduce casual key theft; they do not turn an already compromised
  user session into a trusted environment. On Windows, Electron documents that
  DPAPI protects data from other users but not other applications in the same
  userspace.
- A malicious participant is an intended plaintext recipient. Cryptography
  cannot prevent forwarding, screenshots, or evidence submission.
- Compromised account authentication can modify server-side settings, revoke
  sessions, or request device registration. Existing-device approval prevents
  credentials alone from silently recovering old keys; if policy lets an
  unapproved device join future conversations, credentials alone can compromise
  future content. That policy is therefore an explicit product decision.
- Without an independently verifiable key directory or manual verification, a
  malicious server may substitute a first-contact device key. Device-change
  warnings alone do not fully solve server equivocation.
- Routing and traffic metadata remain visible unless a separate metadata-hiding
  system is built. That is not part of the first release.
- A server can withhold group removals or messages. Clients can detect some
  inconsistencies, but cryptography cannot force service availability.
- Deleted ciphertext, expired attachments, and retention rules do not delete
  copies already decrypted or exported by recipients.

## Trust boundaries

```mermaid
flowchart LR
    R["Sandboxed renderer<br/>plaintext UI"] <-->|"narrow typed IPC"| C["Crypto process<br/>protocol library"]
    C <--> K["OS-protected, atomic<br/>device state store"]
    C -->|"ciphertext envelopes"| A["Orrbit API<br/>auth, routing, rate limits"]
    A <--> D["Database / object store<br/>public keys and ciphertext"]
    A -->|"ciphertext envelopes"| O["Other participant devices"]
    O -->|"encrypted receipts/events"| A
    U["Signed updates and dependency chain"] --> C
    U --> R
```

The server remains trusted for account authentication, routing, rate limiting,
coarse membership policy, sequencing hints, and availability. It is not trusted
with E2EE plaintext, private device keys, or recovery secrets.

The signed desktop client, selected protocol library, crypto process, OS
keystore, and authorized participant devices are inside the confidentiality
boundary. The renderer is a constrained plaintext consumer rather than a
private-key owner. IPC may eventually expose operations tied to an authorized
conversation/device, such as create outbound envelope, process inbound envelope,
approve device, and query status—not generic key export, arbitrary encryption,
arbitrary decryption, or primitive access.

Orrbit already enables Electron sandboxing, context isolation, disabled Node
integration, navigation restrictions, and signed/checksummed updates. Retain
those controls, validate the sender and arguments of every sensitive IPC call,
ship a restrictive production CSP using HTTPS/WSS, disable remote code, keep
Electron patched, pin and audit dependencies, and ensure plaintext and key
material never reach logs or crash reports.

## Protocol and library decision

Orrbit must integrate a maintained protocol implementation. It must not copy a
specification into application code or assemble messaging from low-level crypto
primitives.

### Direct-message candidates

| Candidate | Strengths | Blocking concerns | Disposition |
|---|---|---|---|
| Signal PQXDH + Double Ratchet + Sesame through `libsignal` | Established asynchronous initiation, per-message ratcheting, forward secrecy, post-compromise recovery, multi-device model, and TypeScript bindings backed by Rust | `libsignal` is AGPL-3.0, says external use is unsupported, and says APIs may change without notice; native packaging and support burden need a spike | Best technical fit, but adopt only after legal and maintenance approval |
| MLS with a two-member group | One standard and potentially one state machine for direct and later group conversations; open implementations have permissive licenses | Different semantics and operational maturity from Signal-style per-device sessions; every device-as-leaf policy, state recovery, and two-party UX need careful design | Viable fallback or unifying strategy after a prototype and independent review |
| Olm/Megolm via Matrix `vodozemac` | Mature Matrix ecosystem and device concepts | Carries Matrix-specific room/key-distribution assumptions; not a compelling greenfield fit unless Orrbit adopts Matrix; a [2026 Matrix review](https://matrix.org/blog/2026/02/analysis-of-reported-issues-in-vodozemac/) confirmed an all-zero X25519 check was absent while disputing practical impact inside Matrix | Benchmark only, not the preferred Orrbit path |

The Signal specifications split the necessary concerns:
[PQXDH](https://signal.org/docs/specifications/pqxdh/) covers asynchronous
offline initiation, the
[Double Ratchet](https://signal.org/docs/specifications/doubleratchet/) evolves
message keys and handles bounded out-of-order messages, and
[Sesame](https://signal.org/docs/specifications/sesame/) describes
asynchronous multi-device session management. The available
[`libsignal`](https://github.com/signalapp/libsignal) package supplies
TypeScript bindings and Windows/macOS/Linux native binaries, but its license and
unsupported external API policy are product risks, not footnotes.

### Group-message candidates

Use [MLS](https://www.rfc-editor.org/rfc/rfc9420.html) for a later E2EE group
phase. MLS is standardized for asynchronous groups, forward secrecy,
post-compromise security, and logarithmic membership changes. It defines
KeyPackages, Welcome messages, proposals, commits, and epochs; Orrbit must still
define authenticated application identities, authorization policy, server
ordering, recovery UX, and metadata handling.

Two plausible Rust implementations are:

- [OpenMLS](https://github.com/openmls/openmls), MIT-licensed and focused on RFC
  9420. Its [WebAssembly documentation](https://book.openmls.tech/user_manual/wasm.html)
  also makes clear that platform randomness, time, persistence, and wrappers
  remain application integration work.
- [mls-rs](https://github.com/awslabs/mls-rs), MIT or Apache-2.0 with storage
  traits and WASM support. Its own project status notes that conformance does
  not equal a complete third-party security audit and that some providers are
  experimental.

License, native/ARM64/Windows coverage, transactional storage behavior, release
cadence, audit history, fuzzing, interoperability, and the ability to pin and
update safely must be validated in a disposable prototype before selection.

### Attachment primitive

Attachments need an established streaming file format from a reviewed library,
not a new Orrbit chunk cipher. For example,
[libsodium secretstream](https://doc.libsodium.org/secret-key_cryptography/secretstream)
provides a versioned XChaCha20-Poly1305 streaming construction with tamper and
final-message detection. [libsodium](https://github.com/jedisct1/libsodium) is
ISC-licensed and broadly portable. This is only a candidate attachment
primitive; it is not a messaging protocol, and the chosen binding and exact
format still require review.

### Required selection gate

Before choosing any library, produce a small, throwaway compatibility spike that
proves:

- Windows x64 and ARM64 packaging for the supported Electron release.
- Atomic save/rollback behavior for send, receive, skipped keys, and group
  commits across crashes.
- Multiple devices, offline initiation, out-of-order delivery, duplicate
  delivery, and device revocation.
- Upgrade and state-migration behavior across two library versions.
- Interoperability with the upstream implementation or published vectors.
- No private key or plaintext crosses logs, telemetry, crash reports, or a
  generic renderer bridge.

The spike is evidence for a later decision. It is not production crypto.

## Direct-message design

This section states application responsibilities around an established
protocol; it does not define new cryptographic messages.

### Device identity and prekeys

Each Orrbit installation creates a cryptographic device identity inside the
trusted client boundary. The private identity and protocol state never reach
the server in plaintext. The server stores authenticated public identity
material, signed prekeys or MLS KeyPackages, one-time prekeys where the selected
protocol requires them, expiry, and revocation state.

A login session and a cryptographic device are different records:

- Login sessions answer “may this client use the account?”
- Cryptographic devices answer “may participants encrypt future content to this
  public identity?”

Password, TOTP, or email recovery can establish the first fact but must not
silently establish the second. A new device is unverified until approved by an
existing trusted device or an explicit recovery ceremony. Participants see a
device-change warning and can compare a protocol-defined QR code or numeric
fingerprint. Do not invent an Orrbit fingerprint algorithm.

The server exposes an authenticated, versioned device list. Senders bind an
encryption attempt to the observed version. If it changed before acceptance,
the server rejects the send and the client refetches rather than omitting a new
device or including a revoked one. Manual verification is the minimum viable
control; a transparency or auditable key-directory design is required before
claiming robust protection from a malicious equivocating operator.

A lost device is revoked from another trusted device or through an
account-recovery path that cannot recover its private keys. A compromised device
is treated as having exposed all of its local history, cached plaintext, and
current protocol state: revoke it, notify affected conversations, establish
fresh direct sessions, and remove its MLS leaves. Future secrecy resumes only
after the selected protocol has advanced without the attacker; neither
revocation nor post-compromise security repairs content already stolen.

### Sending

For a logical direct message:

1. The sender refreshes the recipient's active device list and its own other
   active device list.
2. The selected library creates or advances a protocol session for each target
   device, using claimed prekeys when no session exists.
3. The client produces one opaque envelope per target device, all associated
   with one random logical message ID and idempotency key.
4. It atomically commits the new private protocol state and encrypted outbox
   record before the API can acknowledge the send.
5. The API stores and routes envelopes without plaintext access. It rejects
   revoked target devices, stale device-list versions, oversize envelopes,
   duplicates, and unauthorized conversation IDs.
6. Recipient devices persist the receive-state transition before acknowledging
   the envelope, then deliver plaintext to the UI.

The exact transaction and retry rules must come from the chosen library. Orrbit
must not “repair” ratchet state by reusing a key or rebuilding a message under
an old state.

Existing `clientMessageId` idempotency and the local outbox are useful product
patterns, but the current plaintext outbox format is not sufficient. The
encrypted envelope and updated protocol state must have a crash-consistent
relationship.

### Offline, order, and replay

The server assigns a delivery sequence for synchronization, while the protocol
authenticates its own message counters and state. The client accepts legitimate
bounded out-of-order delivery according to the library, caps skipped-key
storage, rejects replay, and presents a recoverable “message unavailable” state
when key material has been discarded. A server sequence is not proof that a
malicious server delivered every message or gave every client the same view.

An offline composer may retain a locally protected draft. It should refresh
device lists and encrypt at send time, not pre-encrypt indefinitely to a stale
device set.

### Receipts and application events

- “Sent” means the server durably accepted all expected target envelopes.
- “Delivered” means at least one active recipient device acknowledged, with
  per-device state retained for diagnosis.
- “Read” is an E2EE application event sent by a recipient device when enabled.
- Typing can remain ephemeral routing metadata for the first release; it must be
  documented as visible to the server.
- Edits, reactions, thread replies, read receipts, and delete tombstones are
  encrypted application events referencing a random logical message ID.
- Server-visible target IDs may remain for routing, pagination, idempotency, and
  abuse controls. This leaks the event graph even when its body is opaque.
- Delete-for-everyone is a signed/ratcheted tombstone and cooperative local
  deletion, not assured erasure from recipient devices.

Scheduled server sends are incompatible with sender-only keys. The first E2EE
phase should either schedule locally while a trusted device is online or mark
scheduled E2EE messages unsupported. Do not escrow keys to preserve the current
server scheduler.

### New devices and history

Default behavior is future messages only. A newly approved device receives new
sessions or is added as a group leaf; it does not ask the server to decrypt and
re-encrypt old content.

Historical transfer is a separate, optional feature:

- A trusted existing device may transfer selected history and current protocol
  state through an authenticated device-to-device channel.
- An encrypted backup may restore history if the user supplies its independent
  recovery secret.
- Without one of those sources, history remains unavailable. The UI must say so
  before device approval completes.

This behavior is more honest and safer than making every account password a
silent decryption escrow.

## Group design

Do not build a custom sender-key protocol. After direct DMs are stable, use MLS
with each cryptographic device represented as an MLS leaf.

- A user added to a group contributes one or more active device KeyPackages.
  An authorized current member proposes/adds them and produces an MLS Commit and
  Welcome according to the library.
- A device addition is also a group membership change; participants can see it.
- Removing a user removes all of that user's active leaves. Revoking one device
  removes that leaf. Future application messages use the committed new epoch.
- The delivery server serializes proposals and commits for a group and rejects
  stale-epoch submissions, but cannot create a valid member commit on its own.
  Concurrent proposals are rebased or retried using library behavior.
- Handshake messages are processed in epoch order. Application messages may use
  normal sync delivery once their required epoch is present.
- A device with irrecoverably lost group state is re-added through a normal
  Welcome or recovers from a trusted device; it does not receive an ad hoc group
  key.
- Group owner and administrator roles remain Orrbit application policy. A role
  change can authorize a member to propose membership operations, but does not
  grant past plaintext or a server-held master key. The client must bind each
  accepted membership change to Orrbit's authenticated role policy and the MLS
  group state. The server may reject an unauthorized operation; it must not be
  able to forge the member-authorized cryptographic change.
- New members receive future history by default. Orrbit's current `FROM_JOIN`
  model aligns with this. “All history” would require an explicit participant
  device to export past plaintext or past keys, weakening past-member
  confidentiality and increasing compromise impact. It should not be in the
  first group release.

MLS reduces per-message fanout compared with pairwise encrypting to every group
device and scales membership updates logarithmically, but it adds persistent
group state, epoch/commit coordination, and harder recovery. Orrbit's current
group size cap of 25 keeps performance comfortable; it does not remove those
correctness obligations.

## Bots and integrations

The audited product has bot-shaped profile/settings placeholders and future
email, Discord, Telegram, or webhook ideas, but no production integration that
needs to be preserved inside the proposed E2EE boundary.

A server webhook, indexer, assistant, or moderation bot cannot read E2EE
messages. If a future bot must participate, it is an explicit conversation
member operating a real endpoint device with visible keys, the same membership
events, and the same revocation rules as any other participant. Users must be
shown that the bot receives plaintext. Giving an invisible server integration a
conversation key would change the trust claim and is not allowed.

Workspace integrations continue to work only in the server-encrypted workspace
scope. External GIF/search requests and link-preview fetches also leak queries or
URLs to providers; E2EE DMs should not invoke them automatically.

## Attachments and media

For an E2EE conversation, all plaintext transformations happen on the sender
device before encryption:

1. Apply orientation, size limits, metadata stripping, image/video/audio
   conversion, and thumbnail/poster/waveform generation locally.
2. Generate a random file key and encrypt each original or derived variant with
   the reviewed streaming format supplied by the selected library.
3. Put the encrypted manifest—filename, content type, dimensions, duration,
   variant keys, and hashes needed for plaintext verification—inside the E2EE
   message.
4. Upload only ciphertext through Orrbit's resumable transport.
5. Authorize upload/download by conversation membership and opaque attachment
   reference. Store ciphertext size and a ciphertext hash for transport
   integrity and retry.
6. On download, authenticate the complete stream before presenting it as valid.
   Decrypt into a protected cache and clean temporary plaintext on best effort.

Consequences must be accepted explicitly:

- The server cannot use Sharp, FFmpeg, document extraction, content-aware MIME
  validation, link preview generation, or antivirus on E2EE plaintext.
- Randomized encryption eliminates cross-user plaintext deduplication. Only an
  idempotent retry of the same ciphertext may deduplicate safely.
- The server can enforce ciphertext byte quotas, envelope structure, rate
  limits, and download authorization, but not trustworthy plaintext type.
- Clients should warn before opening active or risky file types and may integrate
  local OS scanning. This is not equivalent to centralized malware scanning.
- Ephemeral media expiry deletes server ciphertext and asks clients to remove
  cached plaintext and keys. It cannot revoke copies already saved by a
  recipient.
- Removing a member prevents future authorized downloads and future keys; it
  cannot invalidate attachment keys the member already received.

Do not retain plaintext captions, document segments, preview excerpts, MIME,
filenames, or media derivatives in the E2EE server schema.

## Search

E2EE full-text search should be local and device-specific.

- Index only messages and attachment text the current device has decrypted and
  is allowed to retain.
- Encrypt the local index at rest under a device-local key, keep it outside the
  renderer, and make it rebuildable from the local encrypted cache.
- A new device with future-only history searches future-only history.
- Account logout, device revocation, or cache-clearing removes local index keys
  and files on a best-effort basis.
- Workspace/server search returns no E2EE body matches. It may return a
  conversation shell using accepted metadata.

Do not add searchable encryption or send hashed tokens to the server in the
first release. Frequency and equality leakage, dictionary attacks, mutation,
revocation, and multi-device synchronization make that a separate research and
review project.

The current DM `searchText` and revision-search fields must be structurally
forbidden for E2EE messages. The current channel body search attempts a
plaintext substring filter against ciphertext and should not be treated as an
E2EE-compatible search mechanism.

## Notifications

The server should generate a generic event such as “New encrypted message”
without message text, filename, link, or quoted excerpt.

- Generic notification is the default and is forced while the screen is locked.
- A sender-name mode is optional only if product accepts that metadata leak.
- A content preview can be rendered only after local decryption on an unlocked
  device and must be opt-in. The OS notification center may persist it.
- The first release should require unlock/open for notification actions rather
  than decrypt in a background process solely to support reply actions.
- Each device receives and deduplicates its own event. The server does not
  generate content previews from ciphertext.

Orrbit currently defaults desktop notification privacy to preview and persists a
server-side preview; this must be changed before an E2EE beta. Screen-lock
awareness already exists but must actively force the privacy downgrade.

## Backup and recovery

Recovery is a product security choice, not a password-reset detail.

| Model | Security and usability |
|---|---|
| No backup | Smallest attack surface; device loss permanently loses history |
| Trusted-device transfer | Strong practical default; requires a working trusted device and a well-authenticated transfer |
| User-held high-entropy recovery key | Enables server-stored encrypted backup without server decryption; loss of the recovery key means loss of history |
| Password-derived backup | Convenient but permits offline guessing after backup theft and couples content security to password quality |
| Server escrow | Restores easily but contradicts the stated E2EE server threat model |

Recommendation: trusted-device transfer by default, with an optional
high-entropy recovery key that encrypts a versioned backup. The server may store
the ciphertext but not the recovery secret or a server-controlled wrapping key.
The recovery key must be exportable, printable, independently confirmed, and
rotatable by re-encrypting a new backup.

If a password assists local access to a recovery key, use a reviewed
memory-hard KDF and record its parameters with the backup. Do not make an
account password alone the backup root. Account password reset, email recovery,
TOTP recovery codes, and login-session recovery must clearly state that they do
not recover E2EE history.

Backups need rollback/version protections, authenticated metadata, size quotas,
retention, corruption tests, and recovery drills. The current server backup
archive remains appropriate for legacy server-encrypted content, but it will
contain only E2EE ciphertext and public metadata.

## Moderation, abuse, deletion, and retention

E2EE removes proactive server content inspection. That changes the product
contract:

- Keep metadata-based rate limits, message requests, blocks, account/device
  bans, ciphertext size limits, and abusive traffic controls.
- A report explicitly selected by a participant may upload chosen plaintext,
  attachment bytes, and surrounding context to the instance moderator. The UI
  must show exactly what leaves E2EE, obtain consent, and apply separate
  retention/access controls.
- A participant-submitted report is evidence supplied by that participant, not
  a cryptographic proof of a complete or non-repudiable transcript.
- The server cannot proactively scan E2EE text, links, or attachment plaintext
  for spam, malware, policy violations, or illegal content.
- Server deletion removes ciphertext from active storage and later backups
  according to retention policy. It does not delete recipient exports or
  decrypted caches already outside server control.
- Legal hold, eDiscovery, organization-wide search, DLP, content-based bots, and
  server moderation are incompatible with the proposed E2EE scope unless an
  endpoint voluntarily supplies plaintext or the product introduces escrow.

For that reason, workspace channels and workflow conversations should remain
outside the first E2EE boundary.

## Metadata

Even with this design, the Orrbit server can normally observe:

- Account and cryptographic device identifiers, device additions/revocations,
  conversation membership, and group membership operations.
- Sender device and target mailbox or group, unless a later sender-hiding
  transport is added.
- IP address, timing, frequency, ciphertext size, online state, delivery
  acknowledgements, and possibly read/typing events.
- Opaque message, reply, thread, reaction, and attachment relationships needed
  for routing and sync.
- Attachment ciphertext sizes, count, storage duration, and ciphertext hashes.
- Abuse reports and all content a reporter explicitly submits.

Minimize this exposure by using random opaque IDs, eliminating plaintext
derivatives, logging no ciphertext bodies or key packages beyond operational
need, shortening queue/log/IP retention, using generic notifications, removing
global media deduplication, and considering padded size buckets after measuring
their cost. [Signal's sealed-sender design](https://signal.org/blog/sealed-sender/)
illustrates that hiding sender metadata is a separate transport problem and
still does not hide all timing/IP correlations. It is out of scope for the
first Orrbit phase.

Documentation must say “message content and attachment keys are E2EE” rather
than implying that participants, timing, device lists, or all interaction
metadata are hidden.

## Scope comparison

| Factor | DM only | DM + small groups | All private channels | Optional encrypted workspaces | E2EE everywhere | Hybrid: E2EE DMs + server workspace |
|---|---|---|---|---|---|---|
| Security boundary | Narrow and explainable | Broader social graph | Includes organization content | Varies by workspace mode | Broadest confidentiality | Clear personal/work boundary |
| Initial complexity | Medium | High: group epochs/recovery | Very high | Very high: two workspace modes | Extreme | Medium |
| Server full-text search | Lost for DMs | Lost for DMs/groups | Lost in private channels | Lost per encrypted workspace | Lost everywhere | Preserved for workspaces |
| Local search need | Required | Required | Required at scale | Required at scale | Required everywhere | Required only for E2EE DMs |
| Moderation | Participant reports | Harder group abuse | Workspace admins lose inspection | Policy differs per workspace | Server cannot inspect | Existing workspace moderation retained |
| Multi-device history | Must add transfer/recovery | Same plus group state | Large history and device sync | Large per-workspace recovery | Largest recovery burden | Contained first problem |
| New-member history | Direct-device choice | Future-only recommended | Channel history conflict | Per-workspace policy conflict | Widespread conflict | Existing workspace semantics retained |
| Bots | Excluded or visible endpoint bot device | More complex membership | Server bots lose content | Split bot behavior | Server bots break | Workspace bots remain viable |
| Integrations | Content webhooks excluded | Explicit endpoint membership | Most content integrations break | Split integration behavior | Server content integrations break | Workspace integrations remain viable |
| Link/media processing | Local for DMs | Local | Local for private channels | Local per encrypted workspace | Local everywhere | Existing server pipeline retained outside E2EE |
| Notifications | Generic/local decrypt | Same | Same at higher volume | Mixed behavior | Generic everywhere | Generic only for E2EE DMs |
| Backups | Per-user/device ciphertext | Adds group state | Organization backup conflict | Dual backup models | Large, critical system | Smallest viable encrypted-backup scope |
| Account recovery | Cannot imply history recovery | Adds group-state recovery | Organization recovery conflict | Dual recovery semantics | Hardest user-support problem | Contained E2EE recovery boundary |
| Performance/storage | Per-device envelope fanout | MLS state/commits | Large local caches | Mixed and hard to forecast | Highest endpoint burden | Controlled rollout |
| Deduplication | Lost for E2EE DM media | Lost | Largely lost | Lost per encrypted workspace | Lost globally | Server dedup retained for workspace media |
| Product clarity | Good if labeled | Still understandable | Private no longer means admin-visible | Mode confusion risk | Simple claim, large feature loss | Best fit if boundaries are explicit |

The hybrid column is recommended. “Full E2EE everywhere” is not just a larger
version of DM encryption; it replaces core workspace search, moderation, media,
retention, and integration semantics.

## Migration and compatibility

Use a new E2EE conversation successor rather than mutating an existing direct
DM in place.

1. Existing history remains in a clearly labeled, read-only or legacy
   server-encrypted conversation.
2. The participants explicitly start a new E2EE conversation after all required
   clients and devices pass capability checks.
3. The E2EE security mode and protocol version are immutable and downgrade
   locked. Unsupported clients may view the labeled legacy conversation but
   cannot send to or silently replace the E2EE one.
4. No server-side history conversion occurs. A future local import would decrypt
   legacy history on an authorized device and send new E2EE copies with explicit
   provenance; it is out of scope for the first release.
5. Rollback never sends plaintext. If E2EE is unavailable, sending is blocked.
   A user may create a separate legacy conversation only through an explicit
   security warning if Orrbit chooses to offer that escape hatch.

The current unique direct `participantKey` will need to allow a legacy
conversation and its E2EE successor, for example by including security mode or
using an explicit predecessor/successor relation. Reuse Orrbit's existing
capability-negotiation and local-data schema-version mechanisms, extending them
with protocol, envelope, attachment-format, and local-state capabilities.
Treat the E2EE bit as monotonic, not a server hint the client may ignore.

The UI needs a persistent security marker, device verification status, device
change warnings, history-boundary explanation, missing-key states, and precise
wording. A lock icon must never appear on legacy server-encrypted content merely
because it uses AES-GCM at rest.

## Required data-model changes

Names are illustrative. Final columns must follow the selected library's storage
contract rather than freezing a home-grown protocol format.

### Foundation records now implemented

- `DmConversation.securityMode`: immutable
  `SERVER_ENCRYPTED | END_TO_END_ENCRYPTED`; existing/current-created records
  use the former. `successorOfId` and uniqueness by participant pair plus mode
  permit coexistence.
- `CryptographicDevice`: account, foundation state, display/platform,
  timestamps, optional creating login session, monotonic directory version, and
  an absent optional protocol-owned public blob. No private-key field.
- `CryptographicDeviceDirectoryEvent`: sanitized per-account monotonic event.
- `E2eeEnvelope`: opaque per-recipient transport record with protocol/format and
  directory versions. No production writer is enabled.

Database triggers make mode immutable, require current messages/drafts/
scheduled media derivatives to use `SERVER_ENCRYPTED`, require opaque envelopes
to use an E2EE direct conversation, and require null E2EE notification previews.

### Later records

- `DevicePreKey` or `DeviceKeyPackage`: device, protocol-defined public blob,
  signature, public identifier, expiry, and atomic claimed status.
- Protocol/format readiness metadata beyond the existing immutable conversation
  mode.
- Envelope delivery sequence/expiry and a protocol-owned writer layered on the
  existing opaque record.
- `DeviceDelivery`: envelope/device acknowledgement and coarse delivery state.
- `EncryptedGroupHandshake`: group/epoch, opaque proposal/commit/Welcome
  transport data, serialization state, and expiry if MLS is later added.
- `EncryptedKeyBackup`: account/device, opaque backup ciphertext, public KDF or
  wrapping metadata, version, size, and timestamps. No recovery secret.
- An append-only device-directory change record sufficient for device warnings
  and later transparency work.

### Conditional constraints on existing records

For E2EE messages, the database must reject or leave null:

- `encryptedContent` in the current server AES-GCM format and its IV/tag fields.
- `searchText`, revision search text, quotation excerpts, notification previews,
  plaintext drafts, media captions, link-preview fields, document extraction,
  and other body-derived data.
- Plaintext attachment filename/type/dimensions/duration and global plaintext
  checksum-based deduplication.

Keep only routing and product metadata deliberately accepted in the metadata
section. Enforce mode-specific constraints in the database where practical so a
new code path cannot accidentally populate a plaintext derivative.

## Required server changes

- Register, approve, revoke, list, and version cryptographic devices separately
  from login sessions.
- Atomically publish and claim protocol prekeys/KeyPackages without learning
  corresponding private material.
- Accept authenticated opaque envelopes, enforce membership, target-device
  status, device-list version, idempotency, size/rate limits, and delivery
  retention, then route per-device.
- Serialize MLS group handshake operations and epochs in a later group phase
  without interpreting their secrets.
- Store and stream only E2EE attachment ciphertext; bypass server transforms,
  extraction, previews, antivirus, and global content deduplication.
- Emit generic notification events with no content-derived preview.
- Return no body search results, link previews, or server drafts for E2EE
  conversations.
- Store only encrypted recovery backups and enforce quota/version/retention.
- Make security mode and minimum client capability monotonic and fail closed.
- Minimize metadata and ensure application, proxy, audit, metrics, support, and
  crash logs exclude plaintext, private keys, recovery material, and opaque
  bodies unless strictly required.
- Keep account, membership, block, request, abuse-rate, deletion, and ciphertext
  retention controls, while documenting their reduced content visibility.

## Required client changes

- Add a narrowly exposed crypto process or equivalent trusted main-process
  boundary using the selected library.
- Add atomic durable protocol state, protected outbox, recovery state, and a
  renderer-independent local search index.
- Generate device identity, publish prekeys/KeyPackages, approve and revoke
  devices, show verification fingerprints, and react to device-list changes.
- Encrypt/decrypt direct-message envelopes and all supported application events;
  represent missing, delayed, duplicate, invalid, and obsolete-epoch messages
  safely.
- Perform attachment transformation, metadata stripping, encryption,
  resumable-ciphertext upload, authenticated download, local scanning warnings,
  and cache cleanup.
- Enforce generic notifications when locked and make decrypted preview opt-in.
- Implement trusted-device history transfer and optional recovery-key backup
  only after their designs are separately reviewed.
- Replace server search and plaintext drafts with local protected equivalents for
  E2EE conversations.
- Implement explicit participant-report export, showing the exact plaintext and
  attachment evidence sent to moderators.
- Gate all send paths—including reply, edit, reaction, scheduled send,
  attachment retry, notification reply, and share/deep-link flows—on immutable
  security mode and compatible local state.
- Present legacy/E2EE boundaries and never fall back to a server-readable send.

## Security review and test requirements

Before any external E2EE claim:

- Commission an independent review of the final protocol selection, application
  binding, device directory, state transactions, group authorization, attachment
  format, recovery, and Electron boundary. A library audit does not audit
  Orrbit's integration.
- Use upstream test vectors and interoperability tests; add property/fuzz tests
  for envelope parsing and state-machine inputs.
- Fault-inject process termination before and after every durable send/receive
  transition to prove no key/nonce reuse, ratchet rollback, duplicate plaintext,
  or permanent outbox ambiguity.
- Test delayed, duplicated, reordered, corrupted, replayed, and omitted
  envelopes; stale device lists; prekey exhaustion; clock skew; state loss;
  simultaneous device additions; and MLS commit races.
- Test update/state migration in both directions. Protocol rollback must remain
  blocked even if application rollback is supported.
- Red-team renderer compromise, IPC argument validation, same-user local
  processes, malicious attachments, notification leakage, logs, crash dumps,
  telemetry, clipboard, exports, and temp files.
- Run dependency/license review, SBOM generation, pinned reproducible builds
  where feasible, signed release verification, and a rapid upstream
  vulnerability-update process.
- Publish a concise security design, supported versions, metadata statement,
  recovery limits, and responsible disclosure process. Do not call a beta
  audited unless the Orrbit integration itself was reviewed.

Electron's official
[security checklist](https://www.electronjs.org/docs/latest/tutorial/security),
[context-isolation guidance](https://www.electronjs.org/docs/latest/tutorial/context-isolation),
and [`safeStorage` limitations](https://www.electronjs.org/docs/latest/api/safe-storage)
should be minimum platform requirements, not evidence that endpoint compromise
is solved.

## Risk register

| ID | Risk | Severity | Required treatment |
|---|---|---:|---|
| R1 | Malicious server substitutes or equivocates about device keys | Critical | Manual verification for beta; authenticated versioned lists; design transparency/auditing before a strong malicious-operator claim |
| R2 | Renderer, dependency, build, or update compromise steals plaintext/keys | Critical | Narrow crypto IPC, process isolation, signed updates, CSP, patching, SBOM, dependency review, endpoint red team |
| R3 | Crash between protocol-state update and send/receive causes rollback or key reuse | Critical | Library-supported atomic transaction; encrypted outbox coupling; exhaustive fault injection |
| R4 | New/revoked device is omitted or incorrectly included | High | Versioned device list, stale-send rejection, refetch, per-device envelopes/acks, visible device events |
| R5 | Device loss permanently loses history or recovery weakens E2EE | High | Trusted-device transfer; optional high-entropy recovery key; explicit loss UX; no silent/password-only escrow |
| R6 | Legacy/E2EE mixed state silently downgrades a send | Critical | Immutable mode, capability gate, separate successor, no fallback, database constraints, end-to-end send-path tests |
| R7 | Plaintext leaks through search, preview, draft, quote, media, log, or temp derivative | Critical | Mode-specific schema constraints; generic notification; local processing/index; data-flow and telemetry audit |
| R8 | E2EE attachments remove central malware/type protection | High | Client preprocessing and warnings, optional local AV, strict ciphertext quotas, explicit product acceptance |
| R9 | Product moderation, retention, compliance, or integration promises conflict with E2EE | High | Limit scope to DMs, participant report flow, publish limitations, keep workspaces server-encrypted |
| R10 | Selected library license, unsupported API, native packaging, or maintenance becomes untenable | High | Legal/engineering gate, disposable platform spike, pinned update plan, evaluated fallback; never reimplement the protocol |
| R11 | MLS concurrent commits or state loss split a group | High | Server handshake serialization, library-defined retry/resync, interop and partition tests, future-only re-add |
| R12 | Encrypted backup permits offline password guessing or rollback | High | High-entropy independent recovery key, memory-hard KDF only as secondary protection, authenticated versioning, restore tests |
| R13 | Old client sends or displays misleading security state | High | Minimum capabilities, hard send block, forced security UI, rollout telemetry without content |
| R14 | Metadata enables sensitive social-graph or traffic analysis | Medium/High | Data minimization, short retention, padding study, accurate disclosure; consider sender-hiding only later |
| R15 | Loss of search, processing, previews, deduplication, and scheduled sends makes E2EE unusable | High | DM-only prototype, explicit feature matrix, user research, performance/storage measurement before beta |

## Open product and security questions

These must be decided before the architecture is promoted to an implementation
specification:

1. Is the intended adversary only a storage breach, or a malicious Orrbit
   operator/key-directory server? The latter makes transparency or widespread
   manual verification central.
2. Is the first scope strictly newly created one-to-one DMs? Which features are
   deliberately unavailable there: scheduled sends, server drafts, link
   previews, document search, or notification replies?
3. May a password-authenticated but unapproved device receive future E2EE
   messages, or must an existing device/recovery ceremony approve it first?
4. Is permanent history loss acceptable without a trusted device or recovery
   key? Is recovery opt-in or a guided default?
5. For later groups, is future-only history acceptable for new members? If not,
   who is authorized to export history and how is that disclosed?
6. What report evidence may a participant disclose, who may read it, and how
   long is it retained? What legal duties apply to self-hosted operators?
7. Which metadata—sender, typing, read state, reactions, thread graph, attachment
   sizes—is acceptable for the server to observe?
8. What offline retention and local disk budget should each device have, and
   should logout destroy local history keys?
9. Is AGPL-3.0 and `libsignal`'s unsupported-external-use policy acceptable?
   If not, is MLS-for-direct-messages acceptable after review?
10. Which platforms beyond the current Electron targets must share encrypted
    history, and can the candidate library support them with one compatible
    state format?
11. Is a key-transparency system required for beta, for general availability,
    or only before marketing against a malicious operator?
12. Who funds and owns the independent audit, vulnerability response, protocol
    upgrades, and long-term cryptographic maintenance?

## Delivery sequence

This is a gate sequence, not a commitment to ship all phases:

1. **Product decision:** approve the hybrid boundary and feature losses; keep
   current “not E2EE” disclosure.
2. **Disposable library spike:** validate direct-message candidates, licensing,
   platforms, persistence, and upgrade behavior. Delete the spike if the gate
   fails.
3. **Foundations:** cryptographic device model, trusted local store, generic
   notifications, capability/downgrade rules, device UX, and schema constraints.
4. **New direct-DM beta:** text only at first, with multiple devices, local
   search, recovery decision, and reports. No scheduled sends or implicit
   history import.
5. **E2EE attachments:** add only after client processing, cache, file-opening,
   and abuse tradeoffs pass review.
6. **Independent review and remediation:** review the exact implementation and
   retest fixes before a public E2EE claim.
7. **Group decision:** measure the direct-DM result, then decide whether the
   product value justifies MLS group state and recovery. Do not assume it does.

Stop after any gate if the security boundary, usability, license, maintenance,
or operational cost is unacceptable. Server-side encryption at rest plus a
precise disclosure is safer than an under-reviewed E2EE label.

## Audited Orrbit surfaces

The conclusions above were traced through the following current surfaces:

- Authentication, refresh rotation, 2FA, session listing/trust/revocation, and
  Electron refresh-token storage.
- Workspace channels, private-channel authorization, threads, reactions, edits,
  quotations, drafts, scheduled composer behavior, delete/tombstone behavior,
  and delivery/read state.
- Account-global direct and group DMs, message requests, history cutoffs,
  membership changes, reports, blocks, search, notifications, and per-device
  sync.
- Workflow conversations, private notes, status/assignment metadata, and inbox
  behavior.
- Legacy encrypted attachments and the newer media upload, antivirus,
  quarantine, Sharp/FFmpeg processing, derived variants, document extraction,
  object/local storage, checksum deduplication, temporary media, and captions.
- Link previews and remote fetches; Giphy/external-provider surfaces; current
  absence of production bot/integration content flows.
- Durable sync events/cursors, reconnect, offline drafts/outbox/cache,
  compatibility capabilities, backups/restores, invitations, retention, and
  operator security documentation.
- Electron process isolation, preload IPC, navigation policy, CSP, locked-screen
  state, signed updates, checksum verification, and recovery/rollback behavior.

Primary code evidence includes:

- `apps/api/src/lib/encryption.ts`
- `apps/api/src/lib/message-crypto.ts`
- `apps/api/src/modules/auth/`
- `apps/api/src/modules/dm/`
- `apps/api/src/modules/messages/`
- `apps/api/src/modules/media/`
- `apps/api/src/modules/notifications/`
- `apps/api/src/modules/links/`
- `apps/desktop/src/main/session-store.ts`
- `apps/desktop/src/main/index.ts`
- `apps/desktop/src/main/offline-store.ts`
- `apps/desktop/src/main/e2ee-state-store.ts`
- `apps/desktop/src/main/e2ee-ipc.ts`
- `apps/api/prisma/schema.prisma`
- `apps/api/prisma/migrations/20260729120000_e2ee_foundation/migration.sql`
- `packages/shared/src/constants/compatibility.ts`
- `docs/security.md`
- `docs/PRIVATE_MESSAGING.md`
- `docs/ATTACHMENTS.md`
- `docs/NOTIFICATIONS.md`
- `docs/synchronization-authorization.md`
- `docs/operations.md`
- `docs/desktop-security-update-recovery.md`

## Final proposal

Approve only the architecture direction:

> Orrbit will remain accurately described as server-encrypted, not E2EE, while
> it builds and reviews the foundations for a separate E2EE mode. If the
> library, licensing, storage, device-verification, recovery, attachment, and
> moderation gates pass, Orrbit will pilot E2EE for newly created one-to-one
> DMs. It will not silently migrate legacy history, downgrade failed sends,
> invent a cryptographic protocol, or extend E2EE to workspaces by default.

An independent cryptographic and Electron integration review is mandatory
before production use or a public E2EE claim.
