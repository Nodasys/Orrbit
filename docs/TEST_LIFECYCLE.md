# Test lifecycle

Status: verified on Windows, 2026-07-29.

## Root cause

The API assertions completed, but an eagerly created shared `ioredis` client
remained connected after tests imported message and link-preview services.
`process.getActiveResourcesInfo()` identified the remaining resource as a
`TCPSocketWrap`. PostgreSQL was not the remaining handle in the reproduced
case.

The server entry point also owned timers, Fastify, Socket.IO and data clients
implicitly, so shutdown behavior was difficult to exercise as one operation.

## Ownership and shutdown

- `apps/api/src/runtime.ts` owns API start and stop. It prevents duplicate
  start, clears runtime timers, closes Socket.IO and Fastify, then closes shared
  data clients.
- `apps/api/src/lib/api-lifecycle.ts` closes Redis before Prisma and is safe to
  call more than once.
- `apps/api/src/lib/redis.ts` has idempotent disconnect behavior.
- `apps/api/src/tests/test-lifecycle.ts` registers explicit test teardown.
- `apps/api/src/server.ts` delegates signal shutdown to the runtime and no
  longer uses a successful `process.exit()` as normal cleanup.

The intended order is: stop new API work, clear schedulers, close Socket.IO,
close Fastify, disconnect Redis, disconnect Prisma.

## Commands

Normal API suite:

```text
npm test --workspace @orrbit/api
```

Diagnostic-only active-resource report:

```text
npm run test:handles --workspace @orrbit/api
```

The diagnostic preload reports remaining resources and exits with code 86 when
unexpected handles remain. It is not part of normal process termination.

## Evidence

`npm test --workspace @orrbit/api` passed 37 tests and returned naturally in
about seven seconds. No normal test script contains `--test-force-exit`,
`--forceExit`, a successful `process.exit(0)`, or a timeout wrapper.

`api-lifecycle.test.ts` opens both data clients, calls the shared close path,
and proves bounded completion. The bound detects regression; it is not used to
terminate the process.

## Adding a long-lived resource

A new worker, socket, pool, watcher, or timer must have one owner, an
idempotent close method, runtime shutdown integration, and test teardown.
Garbage collection is not lifecycle management.
