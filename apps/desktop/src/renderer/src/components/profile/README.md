# User profile system

## Architecture

| Layer | Responsibility |
| --- | --- |
| `GET /users/:id/profile` | Compact, privacy-filtered card DTO |
| `GET /users/:id/profile/full` | Full profile DTO (About, links, mutual WS, private note for viewer) |
| `privacy.resolver.ts` | Field-level visibility (email, bio, links, presence, joined, mutual WS) |
| `UserProfilePopover` | Compact card (viewport-aware) |
| `FullProfileModal` | Full profile |
| Settings → Profile | Own editable identity (banner, bio, status, links) |
| Settings → Privacy | Canonical visibility controls |

Shared presentation: `ProfileBanner`, `ProfilePrimaryActions`, `ProfileMoreMenu`.

Do **not** return raw `User` rows. Do **not** put email on compact cards for others.

## Compact vs full

- **Compact:** banner, avatar, names, presence, custom status, bio preview, badges/roles, mutual count, actions. Email only for **self**.
- **Full:** + full bio, links, mutual workspace list, private note (viewer-owned), dates when allowed.

## Visibility defaults

| Field | Default audience |
| --- | --- |
| Email | **nobody** |
| Online status | shared_workspace |
| Last active | contacts |
| Joined at | shared_workspace |
| Biography | shared_workspace |
| Links / location / timezone | shared_workspace |
| Mutual workspaces | both users' `showSharedWorkspaces` |

Backend omits hidden fields (empty/null), not CSS-only hiding.

## Global vs workspace identity

- Global: displayName, username, avatar, banner, bio, links, custom status
- Workspace: `workspaceDisplayName` (existing member profile)
- Personal: `UserNickname` / `UserPrivateNote` (viewer-only, never in public payloads)

## Relationship states

`self` | `none` | `contact` | `incoming_request` | `outgoing_request` | `blocked_by_me` | `blocked_me` | `messaging_restricted`

Actions are derived server-side in `availableActions`.

## Badges

Derived (not self-grantable): instance owner, workspace owner/admin. See `PROFILE_BADGES` in `@orrbit/shared`.

## Banner storage

`profileBannerUrl` encodes:

- image URL
- `orrbit:color:#hex`
- `orrbit:gradient:<id>`

## Realtime

`profile.updated` (no email/notes) → member lists + open profile cards refresh.

## Adding a privacy-controlled field

1. Add audience field to `dmPrivacySettingsSchema` + defaults
2. Add `canSeeX` in `privacy.resolver.ts`
3. Filter in `getCompactProfile` / `getFullProfile`
4. Add Privacy settings control
5. Add tests proving the field is absent when denied
6. Never ship the field in realtime payloads to unauthorized clients

## Checklist — new profile field

- [ ] Stable DTO field on compact and/or full only
- [ ] Privacy rule + backend filter
- [ ] Settings edit path (if owner-editable)
- [ ] Shared UI component (not duplicated)
- [ ] i18n keys
- [ ] Tests for allow/deny
- [ ] Realtime payload audit
