# Update troubleshooting

## Instance settings shows "Application updates are not available"

- Ensure the update worker is running: `npm run dev:updater` or `docker compose up update-worker`
- Verify `UPDATER_BASE_URL` and `UPDATER_INTERNAL_TOKEN` match between API and worker
- Check worker logs at `data/update/logs/update.log`

This section concerns self-hosted instance packages. For the Windows application
feed, see [desktop-releases.md](./desktop-releases.md).

The UI reports `No update feed has been published for the selected channel`
when the selected channel returns 404; diagnostics and update history retain the
technical `Feed HTTP 404`. Verify the matching URL in packaged
`resources/update-config.json`, then inspect the same channel directory under
`/opt/orrbit/data/desktop-updates` and `/srv/desktop-updates` in `orrbit-caddy`.
Do not create a placeholder manifest: publish through `release:stable` or
`release:internal` so the feed is signed and activated atomically.

For `untrusted_authenticode`, confirm the selected channel. Stable and Beta
always require a valid Windows publisher signature. Internal / Development may
accept `NotSigned`, but only in a build whose packaged local policy explicitly
allows it. Signature, checksum, size or origin failures are never bypassable.

## Check for updates fails

- Validate manifest JSON against the schema in `packages/shared/src/schemas/update.ts`
- Confirm manifest `channel` matches the selected release channel
- For HTTP source, ensure the mock or remote server is reachable
- Verify `supportedArchitectures` includes the host architecture (`arm64` on Pi)

## Install fails at verification

- Re-run `npm run update:hash -- <version>` and update the manifest
- Ensure the downloaded file size matches `packageSizeBytes`
- If using signatures, confirm `updates/keys/release.pub` matches the signing key

## Install fails at health validation

- Confirm API is running and reachable at `UPDATE_API_HEALTH_URL`
- Run `deploy/pi/health-check.sh` on the host
- Review Docker Compose service status: `docker compose ps`

## Rollback occurred

- Check update history in settings for the failure stage
- Inspect worker logs using the diagnostic reference ID
- Restore manually if needed: `deploy/pi/restore.sh <backup-id>`

## Interrupted update after reboot

The worker runs recovery on startup. If automatic rollback is enabled, it attempts to restore the pre-update backup. If recovery fails, status remains `failed` and manual intervention is required.

## Permission errors on Raspberry Pi

- Run deployment scripts as the dedicated `orrbit` user, not root
- Ensure `data/update` directories are owned by the orrbit user
- Systemd restart units require installation via `deploy/pi/deploy.sh`
