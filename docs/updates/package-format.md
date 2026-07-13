# Update package format

Packages are gzip-compressed tar archives (`.tar.gz`) built from a versioned directory.

## Required files

| File | Purpose |
|------|---------|
| `VERSION` | Target semantic version (must match install plan) |
| `manifest.json` | Copy of release manifest metadata |
| `install-plan.json` | Allowlisted installation steps |

## Optional files

- Application files copied by `copy_release_files`
- `RELEASE_NOTES.md` for documentation inside the package

## Install plan operations

Only these operations are permitted:

### `copy_release_files`

Copies files from the package into the versioned release directory.

```json
{ "type": "copy_release_files", "source": ".", "exclude": ["manifest.json", "install-plan.json"] }
```

### `write_version`

Updates the root `VERSION` file after validation.

```json
{ "type": "write_version", "version": "0.1.1" }
```

### `run_prisma_migrate_marker`

Creates a marker file for controlled database migrations. Does **not** run arbitrary SQL.

```json
{ "type": "run_prisma_migrate_marker", "migrationId": "20260713100000_add_update_manager" }
```

## Staged installation layout

```
data/update/
  releases/
    0.1.0/
    0.1.1/
    current      -> points to active version
    previous     -> points to prior version
  staging/<operation-id>/
  downloads/
  backups/
```

The previous release remains available until post-update health validation succeeds. On failure, automatic rollback restores the backup and release pointer.

## Building a development package

```bash
npm run update:build -- 0.1.1
npm run update:hash -- 0.1.1
# optional: npm run update:sign -- 0.1.1
```

See [development.md](./development.md) for the full local test procedure.
