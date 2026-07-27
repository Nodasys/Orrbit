# Update manifest format

Manifests describe a single Orrbit release. They are validated with `updateManifestSchema` in `@orrbit/shared`.

## Example

```json
{
  "product": "orrbit",
  "channel": "stable",
  "version": "0.1.1",
  "buildNumber": 2,
  "publishedAt": "2026-07-13T08:00:00.000Z",
  "minimumSupportedVersion": "0.1.0",
  "supportedArchitectures": ["arm64", "amd64"],
  "downloadUrl": "https://updates.example.com/packages/orrbit-0.1.1.tar.gz",
  "packageSizeBytes": 1234567,
  "sha256": "abc...64 hex chars...",
  "releaseNotes": "Markdown or plain text release notes.",
  "mandatory": false,
  "restartRequired": true,
  "fullSystemRestartRequired": false,
  "migrations": [],
  "minimumFreeStorageBytes": 536870912,
  "compatibilityVersion": 1,
  "dataCompatibilityVersion": 1,
  "platform": "win32",
  "arch": "x64",
  "signature": {
    "algorithm": "ed25519",
    "publicKeyId": "release-2026",
    "value": "base64 signature of sha256 digest"
  }
}
```

## Fields

| Field | Required | Description |
|-------|----------|-------------|
| `product` | yes | Must be `orrbit` |
| `channel` | yes | `stable`, `beta`, or `development` |
| `version` | yes | Semantic version |
| `buildNumber` | yes | Monotonic build identifier |
| `publishedAt` | yes | ISO-8601 timestamp |
| `minimumSupportedVersion` | yes | Oldest version that can install this release |
| `supportedArchitectures` | yes | e.g. `arm64` for Raspberry Pi |
| `downloadUrl` | yes | HTTPS or local dev URL to `.tar.gz` package |
| `packageSizeBytes` | yes | Exact byte size for progress and validation |
| `sha256` | yes | Lowercase hex digest of the package |
| `releaseNotes` | yes | Shown in settings before install |
| `mandatory` | no | Future use for forced updates |
| `restartRequired` | no | Default `true` |
| `fullSystemRestartRequired` | no | Default `false` |
| `migrations` | no | Irreversible migrations must set `reversible: false` |
| `signature` | no | Ed25519 signature over the package SHA-256 digest |
| `minimumFreeStorageBytes` | no | Default 512 MiB |
| `compatibilityVersion` | desktop release | Must match `ORRBIT_API_COMPATIBILITY_VERSION` |
| `dataCompatibilityVersion` | desktop release | Must match the installed local-data format for rollback safety |
| `platform` | desktop release | Electron platform, for example `win32` |
| `arch` | desktop release | Electron architecture, for example `x64` |

For packaged Windows desktop releases, `signature` is supplied as the base64
RSA/SHA-256 signature string expected by the desktop client. The `.exe` must
also carry a Windows Authenticode signature trusted by the machine. Development
feeds may omit these only when Electron is not packaged.

## Manifest providers

Configure via environment:

- `UPDATE_MANIFEST_SOURCE=local` + `UPDATE_MANIFEST_PATH`
- `UPDATE_MANIFEST_SOURCE=http` + `UPDATE_MANIFEST_URL`

The provider abstraction in `apps/update-worker/src/manifest/` allows adding a future production update server without changing the orchestrator.
