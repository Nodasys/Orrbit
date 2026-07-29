# Media storage validation

Status: local and MinIO core workflows pass; the Phase A media gate remains
incomplete for the gaps listed below.

## Security truth

| Path | Application encryption | Infrastructure protection | Server readability | E2EE |
|---|---|---|---|---|
| Legacy `.enc` attachment | Server-held AES-GCM | Deployment-dependent | Yes | No |
| New local media | None | Host filesystem/volume only | Yes | No |
| New S3 object with `AES256` | None | SSE-S3 when the provider accepts it | Yes | No |
| Test MinIO without KMS | None | Explicitly `external_unverified` | Yes | No |
| Future E2EE attachment | Not implemented | Not applicable | Not defined | No current support |

`S3_SERVER_SIDE_ENCRYPTION` defaults to `AES256`. Setting it to `none` is an
explicit operator choice and records objects as `external_unverified`, never
as `sse-s3`. If the application requests `AES256` from the test MinIO service,
which has no KMS, the upload fails closed.

## Repeatable commands

```text
npm run test:media
npm run test:media:local
npm run test:media:minio
```

The local and MinIO integration commands create a uniquely named database on a
localhost PostgreSQL server, deploy all 39 migrations, run the workflow, and
drop that database. The MinIO command uses the test-only Compose profile,
creates a unique private bucket, cleans the bucket, and stops the service.
Credentials are fixed test credentials confined to `docker-compose.yml`; they
are not sent to the renderer or printed.

## Passed evidence

Local:

- application chunk/resume and repeated-chunk idempotency;
- checksum validation, blob deduplication, and reference counts;
- quota reservation/finalization;
- authorized private download and deleted-member denial;
- HTTP range delivery and `private, no-store`;
- abandoned session expiry and cleanup;
- adapter round trip, stream input, range, byte accounting, deletion, missing
  deletion, and path confinement.

MinIO:

- bucket creation and credentials;
- private object upload/download and range;
- unsigned access denial;
- one-second signed access followed by expiry denial;
- wrong credentials, missing object, and traversal rejection;
- unavailable service detection, restart, and durable read after restart;
- SSE-S3 request rejection without a configured KMS;
- the same application resumable upload, authorization, range, deduplication,
  and cleanup workflow used by local storage.

## Not yet proven

- Orrbit does not use S3 native multipart upload; it assembles application
  chunks and performs one final `PutObject`.
- Real antivirus quarantine and unavailable-scanner behavior need an
  integration environment.
- Sharp/ffmpeg thumbnail, image, video, and audio processing need fixture-based
  integration evidence, not only helper/unit coverage.
- Temporary S3 object cleanup, backup inclusion/exclusion, and diagnostic
  reporting need direct integration assertions.
- MinIO SSE-S3 success needs a TLS-enabled KMS/KES test environment. The
  current environment proves failure behavior only.

These gaps are why media storage is `in_progress` in E2EE readiness and why the
OpenMLS phase did not start.
