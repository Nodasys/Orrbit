# Orrbit release checklist

Use this checklist before publishing a release to any update channel.

## Version and code

- [ ] Bump root `VERSION` file
- [ ] Update `packages/shared` / app changelogs if applicable
- [ ] Run database migrations (`npm run prisma:migrate`)
- [ ] Run full test suite
- [ ] Run `npm run lint`, `npm run format:check`, `npm run typecheck`, and
      `npm run test:migrations`
- [ ] Run `npm run security:claims` and `npm run test:e2ee-foundation`
- [ ] Review `docs/E2EE_READINESS.md`; do not publish an E2EE claim while any
      applicable gate is not complete

## Package

- [ ] Update `updates/sample/` (or release directory) with target version files
- [ ] Update `install-plan.json` with reviewed allowlisted operations only
- [ ] Build package: `npm run update:build -- <version>`
- [ ] Compute checksum: `npm run update:hash -- <version>`
- [ ] Sign package (production): `npm run update:sign -- <version> --key /secure/path/release.key`
- [ ] Verify package size matches manifest `packageSizeBytes`
- [ ] Run `npm run security:package-boundary`; the isolated protocol spike must
      be absent from packaged files and `app.asar`
- [ ] Verify the Windows executable and installer Authenticode status is
      `Valid`; an unsigned development package is not release evidence
- [ ] Run `ORRBIT_PUBLIC_RELEASE=true npm run desktop:signing-readiness`,
      build the exact artifact, then run `npm run desktop:validate-installer`
- [ ] Attach `windows-installer-validation.json` and match its SHA-256 to the
      published installer

## Manifest

- [ ] Set correct `channel`, `version`, `buildNumber`, `publishedAt`
- [ ] Set `minimumSupportedVersion`
- [ ] Include `supportedArchitectures` (`arm64` for Raspberry Pi)
- [ ] Set `downloadUrl` to published package URL
- [ ] Paste `sha256` and `packageSizeBytes`
- [ ] Write user-facing `releaseNotes`
- [ ] Mark irreversible migrations with `reversible: false`
- [ ] Attach `signature` when signing is enabled

## Validation

- [ ] Test install from previous version on a clean Pi-like environment
- [ ] Test rollback by forcing health-check failure
- [ ] Test interruption recovery (kill worker mid-download)
- [ ] Verify update history records success and failure cases
- [ ] Confirm non-admin users cannot access update settings
- [ ] Inspect security wording, notification privacy, diagnostics redaction, and
      the public capability matrix against the exact release

## Publish

- [ ] Upload package to object storage or update CDN
- [ ] Publish manifest to the configured manifest URL
- [ ] Verify production `Check for updates` from an installed instance
- [ ] Monitor update worker logs under `data/update/logs/update.log`

## Post-release

- [ ] Archive signing keys securely
- [ ] Document any manual steps for administrators
- [ ] Retain previous release packages per retention policy
