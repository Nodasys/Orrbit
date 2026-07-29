# Windows signing readiness

Status: integration configured; no real signed artifact has been verified.

## Release behavior

Local unsigned builds remain available. They print that they are development
artifacts and may not be published.

For public packaging, set `ORRBIT_PUBLIC_RELEASE=true`. The pre-build check
requires a certificate source, and the post-install validator requires
`Get-AuthenticodeSignature` to return `Valid`. Missing, invalid, expired, or
untrusted signing therefore blocks the public job.

```text
npm run desktop:signing-readiness
npm run dist:win --workspace @orrbit/desktop
npm run desktop:validate-installer
```

## Certificate and secrets

Use an Authenticode code-signing certificate from a trusted CA:

- exportable OV certificate for conventional CI, accepting reputation buildup;
- EV hardware-backed signing where an authorized signing runner can use it; or
- Azure Trusted Signing after a separate configuration and access review.

For the configured PFX path, GitHub secrets are:

```text
WINDOWS_CSC_LINK
WINDOWS_CSC_KEY_PASSWORD
```

CI maps these to electron-builder's `WIN_CSC_LINK` and
`WIN_CSC_KEY_PASSWORD`. `WINDOWS_CSC_LINK` may hold a CI-safe base64 PFX or a
securely supplied path. The PFX and password must never be committed, logged,
stored in build artifacts, or exposed to pull requests from untrusted forks.

## Verification and metadata

The installer validator records SHA-256, version, architecture, signer subject,
Authenticode status, and whether public-release mode was requested. Update
metadata may describe an artifact as production only when the same artifact
hash has valid Authenticode evidence and the separate Orrbit update-manifest
signature is also valid.

Manual verification:

```powershell
Get-AuthenticodeSignature .\Orrbit-0.1.0-win-x64.exe | Format-List
```

Production signatures require an RFC 3161 timestamp from a trusted timestamp
service. The timestamp must be verified after signing so an artifact remains
valid after certificate expiry.

## Rotation

1. Obtain the replacement before the old certificate expires.
2. Restrict secret access to the release environment and named maintainers.
3. Sign and validate a non-public candidate.
4. Verify publisher continuity, timestamp, installed executable, uninstaller,
   and installer.
5. Replace CI secrets and revoke access to the old PFX.
6. Record certificate thumbprint and first release hash outside the repository.

## Emergency revocation

1. Stop public release and update publication.
2. Revoke the certificate with the CA or disable the cloud-signing identity.
3. Remove signing secrets and audit release-environment access.
4. Identify every artifact hash signed by the affected identity.
5. Publish a security notice and block affected update manifests.
6. Provision a new identity, rebuild from a reviewed commit, sign, timestamp,
   and validate.

`NotSigned` is the verified status of the current local artifact. Signing is
not complete and Orrbit is not production-release-ready.
