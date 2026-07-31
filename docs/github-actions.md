# GitHub Actions

Orrbit uses focused workflows so fast pull request feedback does not wait for
unrelated integration or Windows packaging work. All workflows use Node.js 22,
`npm ci`, the npm lockfile cache, read-only repository permissions, and strict
failure behavior.

## Workflows

| Workflow | Trigger | Purpose |
|---|---|---|
| Pull request checks | every pull request, manual | formatting, lint, generated types, workspace typecheck, security policies, shared/updater/E2EE/release unit tests |
| Backend integration | backend-relevant pull requests, manual | PostgreSQL/Redis, migration validation, API/DM/E2EE/compatibility/notification/media tests |
| Desktop checks | desktop-relevant pull requests, manual | desktop typecheck and all portable desktop integration, reliability, system, routing, command, connection, and media tests |
| Windows package | packaging-relevant pull requests and `main` pushes, tags, manual | real NSIS build, Windows install/launch/uninstall lifecycle, Authenticode policy |
| Main branch validation | every push to `main`, manual | complete merged-state validation, media workflows, and release reliability checks |
| Scheduled reliability | weekly, manual | disposable-stack load or selected failure injection |

Backend and desktop workflows do not run again on `main`: Main branch
validation covers the same merged commit. Windows packaging remains separate
because it requires a Windows runner and is only useful for packaging-related
changes.

## Generated types and local reproduction

`npm run typecheck` is safe in a clean clone after `npm ci`. It runs:

```text
npm run build:shared
npm run prisma:generate
npm run typecheck:workspaces
```

Prisma generation does not connect to a database. Migration and integration
commands still require the test PostgreSQL and Redis services.

Local equivalents:

```powershell
npm ci
npm run typecheck
npm run lint
npm run format:check
npm run security:claims
npm run security:static-boundaries
npm run security:package-boundary
npm run test:migrations
npm test
```

Use `npm run test:backend` and `npm run test:desktop` for the focused suites.
`npm run security:package-boundary` builds a local unpacked desktop package
before scanning it; packaging workflows use the check-only variant after their
installer build.

## Windows packages and public releases

Pull requests validate an unsigned internal package and do not upload the large
installer. Manual and tag builds retain installer artifacts for seven days.
Failure evidence is retained for three days.

A stable tag without a hyphen, or a manual run with `public_release` enabled,
sets `ORRBIT_PUBLIC_RELEASE=true`. The job then fails closed unless the
installer has a trusted Authenticode signature.

Required public-release secrets:

- `WINDOWS_CSC_LINK`
- `WINDOWS_CSC_KEY_PASSWORD`

No repository variable is required by these workflows.

No workflow publishes to production. The separately protected
`npm run release:stable` command retains the public Authenticode gate.
`npm run release:internal` permits a truthful `NotSigned` installer, creates a
GitHub prerelease and publishes only to the Development feed. Both commands
sign the complete manifest and package hash, validate the exact artifacts in
Windows Sandbox, and verify the VPS bytes after all local gates pass.

## Artifacts and quota controls

- updated pull request runs cancel older runs for the same pull request;
- `node_modules` and generated Prisma Client files are never cached;
- backend, desktop, and Windows jobs use conservative path filters;
- Windows installers are not uploaded for pull requests;
- main reliability evidence is retained for seven days;
- scheduled reliability runs weekly and uploads reports only on failure.

## Branch protection

Require `Pull request checks / Static and unit checks` for every pull request.
Backend, desktop, and Windows checks are path-scoped and should be required only
with a ruleset that supports conditional required checks. Protect `main` from
direct pushes and require pull requests. Monitor
`Main branch validation / Full validation` on every merge.

## Reruns and skipped jobs

Open the failed check in the pull request and use **Re-run failed jobs** after
fixing transient infrastructure failures. A skipped backend, desktop, or
Windows workflow means its path filters did not match; it does not weaken the
universal pull request checks. Public signing failures require correcting the
certificate or repository secrets, never bypassing the gate.
