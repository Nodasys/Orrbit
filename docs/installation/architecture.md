# Orrbit first-run installation

This document describes the production first-run installation wizard for Orrbit.

## Architecture

The installation flow spans three layers:

1. **Shared contracts** (`packages/shared/src/schemas/installation.ts`, `types/installation-dto.ts`) — states, wizard steps, validation schemas.
2. **API module** (`apps/api/src/modules/installation/`) — orchestration, persistence, validation pipeline, storage/network/backup apply helpers.
3. **Desktop UI** (`apps/desktop/src/renderer/src/views/SetupWizardView.tsx`) — step-by-step wizard gated by `App.tsx`.

Route protection is enforced by `apps/api/src/middlewares/installation-guard.ts`:

- Before configuration: only installation endpoints and minimal health/auth probes are allowed.
- After configuration: installation wizard endpoints return 404 (except read-only status for diagnostics).

## State machine

```
not_started → language_selection → administrator_creation → instance_configuration
→ storage_configuration → network_configuration → startup_configuration
→ backup_configuration → review → installation_validation → completed | failed
```

Failed validation returns to `failed` while preserving saved configuration. Retry resumes from `review`.

## Security model

- Installation only runs when `Installation.state !== completed`.
- Initial administrator creation is rate-limited and guarded by a server-side installation lock during validation.
- Only one `isInstanceOwner` account may exist during setup.
- Installation sessions expire and are invalidated after completion.
- Filesystem paths are allowlisted in `installation-storage.ts`.
- Passwords, tokens, and secrets are never logged.
- Reset requires instance owner authentication, password confirmation, typed `"RESET ORRBIT"`, and a backup before state wipe.

## Raspberry Pi integration

During final validation, markers are written under `data/installation/`:

- `storage.json`, `network.json`, `startup.json`, `backup-schedule.json`, `instance-preferences.json`
- `systemd/orrbit-autostart.service` stub

Apply on the device with:

```bash
bash deploy/raspberry/scripts/apply-installation-config.sh
```

## Development testing

### Fresh installation locally

1. Start dependencies: `npm run db:up`
2. Apply migrations: `npm run prisma:migrate`
3. Reset installation state: `npm run reset:installation`
4. Start API and desktop: `npm run dev:api` and `npm run dev:desktop`
5. Open the app — the setup wizard appears automatically.

### Reset development installation state

```bash
npm run reset:installation
```

This clears the `Installation` row, removes instance owner accounts, and deletes installation sessions. Existing workspaces from seeded data are not removed unless they belonged to deleted owners.

### Test interruption and recovery

1. Begin setup and proceed to the review step.
2. Click **Apply configuration**.
3. Stop the API process during validation.
4. Restart the API and reload the wizard — progress resumes from `installation_validation` with polling.
5. Confirm the flow completes to the success screen.

### Raspberry Pi first start

1. Deploy with existing Pi scripts (`rpi:bootstrap`, `rpi:deploy`).
2. On first boot with an empty user database, only the installation UI is accessible.
3. Complete the wizard without SSH or manual `.env` edits.
4. Run `apply-installation-config.sh` on the Pi to enable autostart and backup schedule markers.

## Troubleshooting

| Symptom | Likely cause | Action |
|--------|--------------|--------|
| Wizard does not appear | Users already exist or installation marked completed | Run `npm run reset:installation` in dev |
| Storage test fails | Path not writable or insufficient space | Choose recommended storage or free disk space |
| Validation fails on backups | Destination unavailable | Disable automatic backups temporarily or fix storage |
| Normal login blocked | Setup incomplete | Finish wizard or reset in dev |
| Wizard URL after setup | Guard returns 404 | Expected — use normal login |

## Adding a new wizard step safely

1. Add the state and step to `packages/shared` schemas and DTOs.
2. Extend `installation-state.ts` mappings and flow order.
3. Add service method with step guard (`row.state` check) and audit log entry.
4. Expose a single-purpose API route; register it in `installation-guard.ts` allowlist.
5. Add frontend step UI, store action, and i18n keys in `en.json` / `fr.json`.
6. Include the step in the validation pipeline if it affects runtime behavior.
7. Add integration tests for happy path, invalid input, and out-of-order rejection.
