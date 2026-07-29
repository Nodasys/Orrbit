import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { io, type Socket } from "socket.io-client";
import {
  assertSafeTarget,
  compareBudget,
  percentile,
  persistRun,
  type ReliabilityEnvironment,
  type ReliabilityRun,
  type ScenarioResult,
  runCommand,
} from "./core.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const command = args[0] ?? "help";
const full = args.includes("--full");
const seed = Number(process.env.ORRBIT_RELIABILITY_SEED ?? Date.now() % 2_147_483_647);
const startedAt = new Date();
const timeline: ReliabilityRun["timeline"] = [];
const sanitizedLog: string[] = [];

function mark(event: string): void {
  timeline.push({ at: new Date().toISOString(), event });
}

function git(...gitArgs: string[]): string {
  try {
    return execFileSync("git", gitArgs, { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

function buildVersion(): string {
  try {
    return execFileSync(
      process.execPath,
      ["-e", "process.stdout.write(require('fs').readFileSync('VERSION','utf8').trim())"],
      {
        cwd: root,
        encoding: "utf8",
      },
    );
  } catch {
    return "unknown";
  }
}

function safety(destructive = false) {
  return assertSafeTarget({
    environment: process.env.ORRBIT_RELIABILITY_ENV,
    targetUrl: process.env.ORRBIT_RELIABILITY_TARGET_URL,
    allowedHosts: process.env.ORRBIT_RELIABILITY_ALLOWED_HOSTS,
    armed: process.env.ORRBIT_RELIABILITY_ARMED,
    destructive,
  });
}

async function finish(
  category: string,
  environment: ReliabilityEnvironment,
  targetHost: string,
  scenarios: ScenarioResult[],
  regressions: ReliabilityRun["regressions"] = [],
): Promise<void> {
  const completedAt = new Date();
  const failed =
    scenarios.some((scenario) => scenario.status === "failed") || regressions.length > 0;
  const run: ReliabilityRun = {
    runId: `${completedAt.toISOString().replace(/[:.]/g, "-")}-${category}-${randomUUID().slice(0, 8)}`,
    build: buildVersion(),
    commit: git("rev-parse", "HEAD"),
    environment,
    category,
    status: failed ? "failed" : "passed",
    seed,
    startedAt: startedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    durationMs: completedAt.getTime() - startedAt.getTime(),
    targetHost,
    timeline,
    scenarios,
    regressions,
    sanitizedLog,
  };
  const path = await persistRun(root, run);
  console.log(JSON.stringify({ status: run.status, runId: run.runId, result: path }, null, 2));
  process.exitCode = failed ? 1 : 0;
}

interface Gate {
  name: string;
  category: string;
  command: string;
  args: string[];
  timeoutMs?: number;
  requiresDatabase?: boolean;
  fullOnly?: boolean;
}

async function runRelease(): Promise<void> {
  const { environment, target } = safety();
  const testDatabaseUrl = process.env.TEST_DATABASE_URL;
  const baseEnv = testDatabaseUrl
    ? { DATABASE_URL: testDatabaseUrl, TEST_DATABASE_URL: testDatabaseUrl }
    : {};
  const gates: Gate[] = [
    { name: "formatting", category: "static", command: "git", args: ["diff", "--check"] },
    {
      name: "reliability-safety",
      category: "test-system",
      command: process.execPath,
      args: ["--import", "tsx", "--test", "scripts/reliability/reliability.test.ts"],
    },
    {
      name: "shared-typecheck",
      category: "typecheck",
      command: "npm",
      args: ["run", "typecheck", "--workspace", "@orrbit/shared"],
    },
    {
      name: "api-typecheck",
      category: "typecheck",
      command: "npm",
      args: ["run", "typecheck", "--workspace", "@orrbit/api"],
    },
    {
      name: "desktop-typecheck",
      category: "typecheck",
      command: "npm",
      args: ["run", "typecheck", "--workspace", "@orrbit/desktop"],
    },
    {
      name: "updater-typecheck",
      category: "typecheck",
      command: "npm",
      args: ["run", "typecheck", "--workspace", "@orrbit/update-worker"],
    },
    { name: "shared-unit", category: "unit", command: "npm", args: ["run", "test:shared"] },
    { name: "updater-unit", category: "unit", command: "npm", args: ["run", "test:updater"] },
    {
      name: "desktop-core",
      category: "unit",
      command: "npm",
      args: ["run", "test:desktop-integration"],
    },
    {
      name: "desktop-resilience-secure-storage",
      category: "client-resilience",
      command: "npm",
      args: ["run", "test:desktop-reliability"],
    },
    {
      name: "connection-backoff",
      category: "event-synchronization",
      command: "npm",
      args: ["run", "test:connection"],
    },
    {
      name: "permission-integration",
      category: "permission",
      command: "npm",
      args: ["run", "test:instance-auth"],
      requiresDatabase: true,
    },
    {
      name: "operations-security",
      category: "permission",
      command: "npm",
      args: ["run", "test:operations-security"],
      requiresDatabase: true,
    },
    {
      name: "message-idempotency-sync",
      category: "event-synchronization",
      command: process.execPath,
      args: [
        "--import",
        "tsx",
        "--import",
        "./apps/api/src/tests/test-lifecycle.ts",
        "--test",
        "apps/api/src/modules/sync/sync.integration.test.ts",
        "apps/api/src/tests/message-threads-reactions.integration.test.ts",
      ],
      requiresDatabase: true,
    },
    {
      name: "media-upload-quota",
      category: "integration",
      command: "npm",
      args: ["run", "test:media:quota"],
      requiresDatabase: true,
    },
    {
      name: "media-upload-delivery",
      category: "integration",
      command: "npm",
      args: ["run", "test:media:uploads"],
      requiresDatabase: true,
    },
    {
      name: "abuse-and-invites",
      category: "integration",
      command: "npm",
      args: ["run", "test:abuse:integration"],
      requiresDatabase: true,
    },
    {
      name: "migration-deploy",
      category: "migration",
      command: "npm",
      args: ["run", "prisma:deploy", "--workspace", "@orrbit/api"],
      requiresDatabase: true,
    },
    {
      name: "backup-verification",
      category: "backup",
      command: "npm",
      args: ["run", "test:operations"],
    },
    {
      name: "api-build",
      category: "build",
      command: "npm",
      args: ["run", "build", "--workspace", "@orrbit/api"],
    },
    {
      name: "desktop-build",
      category: "build",
      command: "npm",
      args: ["run", "build", "--workspace", "@orrbit/desktop"],
      timeoutMs: 300_000,
    },
    {
      name: "windows-package",
      category: "installer",
      command: "npm",
      args: ["run", "desktop:pack:win"],
      timeoutMs: 600_000,
      fullOnly: true,
    },
    {
      name: "windows-installer",
      category: "installer",
      command: "npm",
      args: ["run", "dist:win", "--workspace", "@orrbit/desktop"],
      timeoutMs: 900_000,
      fullOnly: true,
    },
    {
      name: "dependency-security",
      category: "security",
      command: "npm",
      args: ["audit", "--omit=dev", "--audit-level=high"],
      timeoutMs: 180_000,
    },
  ];
  const scenarios: ScenarioResult[] = [];
  mark(`release validation started (${full ? "full" : "fast"})`);
  for (const gate of gates) {
    if (gate.fullOnly && !full) {
      scenarios.push({
        name: gate.name,
        category: gate.category,
        status: "skipped",
        durationMs: 0,
        expected: "Run in the full Windows release pipeline",
        actual: "Skipped by fast validation",
      });
      continue;
    }
    if (gate.requiresDatabase && !testDatabaseUrl) {
      scenarios.push({
        name: gate.name,
        category: gate.category,
        status: "failed",
        durationMs: 0,
        expected: "Run against an explicitly named disposable test database",
        actual: "TEST_DATABASE_URL is missing",
      });
      continue;
    }
    mark(`${gate.name} started`);
    const result = await runCommand({
      command: gate.command,
      args: gate.args,
      cwd: root,
      timeoutMs: gate.timeoutMs ?? 180_000,
      env: baseEnv,
    });
    sanitizedLog.push(...result.log.map((line) => `[${gate.name}] ${line}`));
    scenarios.push({
      name: gate.name,
      category: gate.category,
      status: result.exitCode === 0 && !result.timedOut ? "passed" : "failed",
      durationMs: result.durationMs,
      expected: "Command exits successfully within its timeout",
      actual: result.timedOut ? "Timed out and was cancelled" : `Exit code ${result.exitCode}`,
      error: result.exitCode === 0 ? undefined : (result.log.at(-1) ?? "Command failed"),
    });
    mark(`${gate.name} ${result.exitCode === 0 ? "passed" : "failed"}`);
  }
  await finish("release", environment, target.host, scenarios);
}

interface AccountInput {
  email: string;
  password: string;
  devices?: number;
}

interface Session {
  token: string;
  refreshToken?: string;
  userId: string;
  workspaceId: string;
  channelId: string;
  accountIndex: number;
}

async function apiRequest<T>(
  target: URL,
  path: string,
  init: RequestInit = {},
  token?: string,
): Promise<{ body: T; durationMs: number; status: number }> {
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  const response = await fetch(new URL(`/api${path}`, target), {
    ...init,
    signal: controller.signal,
    headers: {
      Accept: "application/json",
      ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      "X-Client-Version": buildVersion(),
      "X-Client-Platform": "reliability-runner",
      "X-Api-Contract-Version": "1",
      "X-Local-Data-Schema-Version": "1",
      "X-Client-Capabilities": "event_stream_sync,threads,reactions,resumable_uploads",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  }).finally(() => clearTimeout(timer));
  const text = await response.text();
  const body = text ? JSON.parse(text) : {};
  if (!response.ok) {
    throw new Error(`${init.method ?? "GET"} ${path}: ${response.status} ${JSON.stringify(body)}`);
  }
  return {
    body: body as T,
    durationMs: Math.round(performance.now() - started),
    status: response.status,
  };
}

async function loadAccounts(): Promise<AccountInput[]> {
  const path = process.env.ORRBIT_RELIABILITY_ACCOUNTS_FILE;
  if (!path) throw new Error("ORRBIT_RELIABILITY_ACCOUNTS_FILE is required for load tests");
  const parsed = JSON.parse(await readFile(resolve(path), "utf8"));
  if (
    !Array.isArray(parsed) ||
    parsed.length < 2 ||
    parsed.some(
      (account) =>
        !account || typeof account.email !== "string" || typeof account.password !== "string",
    )
  ) {
    throw new Error("Accounts file must contain at least two disposable {email,password} users");
  }
  return parsed;
}

async function loginSessions(target: URL, accounts: AccountInput[], latencies: number[]) {
  const sessions: Session[] = [];
  for (const [accountIndex, account] of accounts.entries()) {
    const devices = Math.max(1, Math.min(5, account.devices ?? 1));
    for (let device = 0; device < devices; device += 1) {
      const login = await apiRequest<{
        user: { id: string };
        tokens: { accessToken: string; refreshToken?: string };
      }>(target, "/auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier: account.email, password: account.password }),
      });
      latencies.push(login.durationMs);
      const restored =
        device === 0 && login.body.tokens.refreshToken
          ? await apiRequest<{ tokens: { accessToken: string; refreshToken?: string } }>(
              target,
              "/auth/refresh",
              {
                method: "POST",
                body: JSON.stringify({ refreshToken: login.body.tokens.refreshToken }),
              },
            )
          : null;
      const tokens = restored?.body.tokens ?? login.body.tokens;
      const workspaces = await apiRequest<{ workspaces: Array<{ id: string }> }>(
        target,
        "/workspaces",
        {},
        tokens.accessToken,
      );
      const workspaceId = workspaces.body.workspaces[0]?.id;
      if (!workspaceId) throw new Error(`Disposable account ${accountIndex + 1} has no workspace`);
      const channels = await apiRequest<{ channels: Array<{ id: string }> }>(
        target,
        `/workspaces/${workspaceId}/channels`,
        {},
        tokens.accessToken,
      );
      const channelId = channels.body.channels[0]?.id;
      if (!channelId) throw new Error(`Disposable account ${accountIndex + 1} has no channel`);
      sessions.push({
        token: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        userId: login.body.user.id,
        workspaceId,
        channelId,
        accountIndex,
      });
    }
  }
  return sessions;
}

function connectSocket(
  target: URL,
  session: Session,
): Promise<{ socket: Socket; durationMs: number }> {
  const started = performance.now();
  return new Promise((resolveConnect, reject) => {
    const socket = io(target.origin, {
      transports: ["websocket"],
      reconnection: false,
      timeout: 15_000,
      auth: {
        token: session.token,
        clientVersion: buildVersion(),
        platform: "reliability-runner",
        channel: "internal",
        apiContractVersion: 1,
        localDataSchemaVersion: 1,
        capabilities: ["event_stream_sync", "threads", "reactions", "resumable_uploads"],
      },
    });
    socket.once("connect", () =>
      resolveConnect({ socket, durationMs: Math.round(performance.now() - started) }),
    );
    socket.once("connect_error", (error) => {
      socket.disconnect();
      reject(error);
    });
  });
}

async function runCollaborationWorkload(
  target: URL,
  sessions: Session[],
  requestLatencies: number[],
): Promise<ScenarioResult[]> {
  const users = [...new Map(sessions.map((session) => [session.userId, session])).values()];
  const [primary, secondary] = users;
  if (!primary || !secondary) throw new Error("Two distinct users are required");
  const results: ScenarioResult[] = [];

  const messagingStarted = performance.now();
  try {
    const created = await apiRequest<{ message: { id: string; version?: number } }>(
      target,
      `/channels/${primary.channelId}/messages`,
      {
        method: "POST",
        body: JSON.stringify({
          content: `reliability collaboration ${seed}`,
          clientMessageId: `reliability-collaboration-${seed}`,
        }),
      },
      primary.token,
    );
    requestLatencies.push(created.durationMs);
    const root = created.body.message;
    const edited = await apiRequest<{ message: { version?: number } }>(
      target,
      `/messages/${root.id}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          content: `reliability collaboration edited ${seed}`,
          expectedVersion: root.version ?? 1,
        }),
      },
      primary.token,
    );
    await apiRequest(
      target,
      `/messages/${root.id}/reactions`,
      { method: "POST", body: JSON.stringify({ emoji: "👍", active: true }) },
      secondary.token,
    );
    const reply = await apiRequest<{ message: { id: string } }>(
      target,
      `/channels/${primary.channelId}/messages`,
      {
        method: "POST",
        body: JSON.stringify({
          content: `reliability thread reply ${seed}`,
          parentId: root.id,
          clientMessageId: `reliability-thread-${seed}`,
        }),
      },
      secondary.token,
    );
    await apiRequest(target, `/messages/${root.id}/replies?limit=30`, {}, primary.token);
    await apiRequest(
      target,
      `/channels/${primary.channelId}/read`,
      { method: "POST", body: JSON.stringify({ lastReadMessageId: root.id }) },
      secondary.token,
    );

    const expectedVersion = edited.body.message.version ?? (root.version ?? 1) + 1;
    const concurrent = await Promise.allSettled(
      ["A", "B"].map((suffix) =>
        apiRequest(
          target,
          `/messages/${root.id}`,
          {
            method: "PATCH",
            body: JSON.stringify({
              content: `reliability concurrent edit ${suffix} ${seed}`,
              expectedVersion,
            }),
          },
          primary.token,
        ),
      ),
    );
    if (concurrent.filter((result) => result.status === "fulfilled").length !== 1) {
      throw new Error("Optimistic concurrency did not accept exactly one edit");
    }

    const events = await apiRequest<{
      events: Array<{ sequence: string }>;
    }>(
      target,
      `/sync/workspace/${primary.workspaceId}/events?after=0&limit=100`,
      {},
      primary.token,
    );
    const sequences = events.body.events.map((event) => BigInt(event.sequence));
    if (sequences.some((sequence, index) => index > 0 && sequence <= sequences[index - 1]!)) {
      throw new Error("Workspace sync events were not strictly ordered");
    }
    if (!reply.body.message.id || sequences.length === 0) {
      throw new Error("Thread reply or offline catch-up event was not persisted");
    }
    results.push({
      name: "edits-reactions-threads-read-catch-up",
      category: "messaging",
      status: "passed",
      durationMs: Math.round(performance.now() - messagingStarted),
      expected: "Concurrent collaboration remains ordered, idempotent, and conflict-safe",
      actual: `${sequences.length} ordered sync events; exactly one concurrent edit committed`,
    });
  } catch (error) {
    results.push({
      name: "edits-reactions-threads-read-catch-up",
      category: "messaging",
      status: "failed",
      durationMs: Math.round(performance.now() - messagingStarted),
      expected: "Concurrent collaboration remains ordered, idempotent, and conflict-safe",
      actual: "Advanced channel workload failed",
      error: error instanceof Error ? error.message : String(error),
    });
  }

  const dmStarted = performance.now();
  try {
    const conversation = await apiRequest<{ id: string }>(
      target,
      "/dm/conversations/direct",
      { method: "POST", body: JSON.stringify({ userId: secondary.userId }) },
      primary.token,
    );
    const dm = await apiRequest<{ id: string }>(
      target,
      `/dm/conversations/${conversation.body.id}/messages`,
      {
        method: "POST",
        body: JSON.stringify({
          content: `reliability direct message ${seed}`,
          clientMessageId: `reliability-dm-${seed}`,
        }),
      },
      primary.token,
    );
    const requests = await apiRequest<{
      requests: Array<{ id: string; conversationId: string }>;
    }>(target, "/dm/requests", {}, secondary.token);
    const pending = requests.body.requests.find(
      (request) => request.conversationId === conversation.body.id,
    );
    if (pending) {
      await apiRequest(
        target,
        `/dm/requests/${pending.id}/accept`,
        { method: "POST", body: "{}" },
        secondary.token,
      );
    }
    await apiRequest(
      target,
      `/dm/messages/${dm.body.id}`,
      {
        method: "PATCH",
        body: JSON.stringify({ content: `reliability direct message edited ${seed}` }),
      },
      primary.token,
    );
    await apiRequest(
      target,
      `/dm/messages/${dm.body.id}/reactions`,
      { method: "POST", body: JSON.stringify({ emoji: "👍" }) },
      secondary.token,
    );
    const reply = await apiRequest<{ id: string }>(
      target,
      `/dm/conversations/${conversation.body.id}/messages`,
      {
        method: "POST",
        body: JSON.stringify({
          content: `reliability direct thread ${seed}`,
          parentId: dm.body.id,
          clientMessageId: `reliability-dm-thread-${seed}`,
        }),
      },
      secondary.token,
    );
    await apiRequest(
      target,
      `/dm/messages/${dm.body.id}/thread/replies?limit=30`,
      {},
      primary.token,
    );
    await apiRequest(
      target,
      `/dm/conversations/${conversation.body.id}/read`,
      { method: "POST", body: JSON.stringify({ lastReadMessageId: reply.body.id }) },
      primary.token,
    );
    results.push({
      name: "direct-message-edit-reaction-thread-read",
      category: "messaging",
      status: "passed",
      durationMs: Math.round(performance.now() - dmStarted),
      expected: "Two distinct users complete the direct-message lifecycle",
      actual: "Direct message, edit, reaction, thread reply, and read marker completed",
    });
  } catch (error) {
    results.push({
      name: "direct-message-edit-reaction-thread-read",
      category: "messaging",
      status: "failed",
      durationMs: Math.round(performance.now() - dmStarted),
      expected: "Two distinct users complete the direct-message lifecycle",
      actual: "Direct-message workload failed",
      error: error instanceof Error ? error.message : String(error),
    });
  }

  const transferStarted = performance.now();
  try {
    const payload = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z9i8AAAAASUVORK5CYII=",
      "base64",
    );
    const upload = await apiRequest<{
      id: string;
    }>(
      target,
      "/media/uploads",
      {
        method: "POST",
        body: JSON.stringify({
          channelId: primary.channelId,
          filename: `reliability-${seed}.png`,
          mimeType: "image/png",
          sizeBytes: payload.byteLength,
          sendAsDocument: true,
          idempotencyKey: `reliability-upload-${seed}`,
          chunked: false,
        }),
      },
      primary.token,
    );
    const form = new FormData();
    form.append(
      "file",
      new Blob([new Uint8Array(payload)], { type: "image/png" }),
      `reliability-${seed}.png`,
    );
    const completed = await apiRequest<{
      attachment: { id: string } | null;
    }>(target, `/media/uploads/${upload.body.id}`, { method: "POST", body: form }, primary.token);
    const attachmentId = completed.body.attachment?.id;
    if (!attachmentId) throw new Error("Upload completed without an attachment");
    await apiRequest(
      target,
      `/channels/${primary.channelId}/messages`,
      {
        method: "POST",
        body: JSON.stringify({
          content: "",
          attachmentIds: [attachmentId],
          clientMessageId: `reliability-attachment-${seed}`,
        }),
      },
      primary.token,
    );
    const downloaded = await fetch(
      new URL(`/api/media/attachments/${attachmentId}/content`, target),
      {
        headers: { Authorization: `Bearer ${secondary.token}` },
      },
    );
    if (!downloaded.ok || !Buffer.from(await downloaded.arrayBuffer()).equals(payload)) {
      throw new Error(`Downloaded attachment did not match (${downloaded.status})`);
    }
    results.push({
      name: "file-upload-message-download",
      category: "storage",
      status: "passed",
      durationMs: Math.round(performance.now() - transferStarted),
      expected: "A channel member uploads, attaches, and another member downloads exact bytes",
      actual: `${payload.byteLength} bytes round-tripped`,
    });
  } catch (error) {
    results.push({
      name: "file-upload-message-download",
      category: "storage",
      status: "failed",
      durationMs: Math.round(performance.now() - transferStarted),
      expected: "A channel member uploads, attaches, and another member downloads exact bytes",
      actual: "File-transfer workload failed",
      error: error instanceof Error ? error.message : String(error),
    });
  }

  return results;
}

async function runLoad(): Promise<void> {
  const { environment, target } = safety();
  const accounts = await loadAccounts();
  const scenarios: ScenarioResult[] = [];
  const loginLatencies: number[] = [];
  const requestLatencies: number[] = [];
  const connectionLatencies: number[] = [];
  const sockets: Socket[] = [];
  const iterations = Math.max(
    1,
    Math.min(100, Number(process.env.ORRBIT_RELIABILITY_ITERATIONS ?? 10)),
  );
  const mutate = process.env.ORRBIT_RELIABILITY_MUTATING === "true";
  mark("multi-user workload started");
  let sessions: Session[] = [];
  const loginStarted = performance.now();
  try {
    sessions = await loginSessions(target, accounts, loginLatencies);
    scenarios.push({
      name: "login-session-restoration",
      category: "workload",
      status: "passed",
      durationMs: Math.round(performance.now() - loginStarted),
      expected: "All distinct disposable users authenticate and restore a session",
      actual: `${accounts.length} users, ${sessions.length} device sessions`,
      metrics: {
        loginP50Ms: percentile(loginLatencies, 0.5),
        loginP95Ms: percentile(loginLatencies, 0.95),
      },
    });
  } catch (error) {
    scenarios.push({
      name: "login-session-restoration",
      category: "workload",
      status: "failed",
      durationMs: Math.round(performance.now() - loginStarted),
      expected: "All distinct disposable users authenticate and restore a session",
      actual: "Authentication or workspace discovery failed",
      error: error instanceof Error ? error.message : String(error),
    });
    await finish("load", environment, target.host, scenarios);
    return;
  }

  const rampStarted = performance.now();
  try {
    const rampDelay = Math.max(
      0,
      Math.min(5_000, Number(process.env.ORRBIT_RELIABILITY_RAMP_DELAY_MS ?? 100)),
    );
    for (const session of sessions) {
      const connected = await connectSocket(target, session);
      sockets.push(connected.socket);
      connectionLatencies.push(connected.durationMs);
      if (rampDelay) await new Promise((resolveDelay) => setTimeout(resolveDelay, rampDelay));
    }
    scenarios.push({
      name: "websocket-gradual-ramp",
      category: "connection",
      status: "passed",
      durationMs: Math.round(performance.now() - rampStarted),
      expected: "Every device establishes one authenticated WebSocket",
      actual: `${sockets.length}/${sessions.length} connected`,
      metrics: {
        successRate: sockets.length / sessions.length,
        connectP50Ms: percentile(connectionLatencies, 0.5),
        connectP95Ms: percentile(connectionLatencies, 0.95),
      },
    });
  } catch (error) {
    scenarios.push({
      name: "websocket-gradual-ramp",
      category: "connection",
      status: "failed",
      durationMs: Math.round(performance.now() - rampStarted),
      expected: "Every device establishes one authenticated WebSocket",
      actual: `${sockets.length}/${sessions.length} connected`,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  const workloadStarted = performance.now();
  let sent = 0;
  let duplicateVerified = 0;
  try {
    for (let iteration = 0; iteration < iterations; iteration += 1) {
      for (const session of sessions) {
        const paths = [
          "/auth/me",
          "/workspaces",
          `/workspaces/${session.workspaceId}/channels`,
          `/channels/${session.channelId}/messages?limit=30`,
          `/workspaces/${session.workspaceId}/search?q=reliability`,
          "/sync/scopes",
        ];
        const path = paths[(iteration + session.accountIndex) % paths.length]!;
        const response = await apiRequest<unknown>(target, path, {}, session.token);
        requestLatencies.push(response.durationMs);
        if (mutate && iteration % 10 === 0) {
          const clientMessageId = `reliability-${seed}-${session.accountIndex}-${iteration}`;
          const body = JSON.stringify({
            content: `reliability seed=${seed} iteration=${iteration}`,
            clientMessageId,
          });
          const first = await apiRequest<{ message: { id: string } }>(
            target,
            `/channels/${session.channelId}/messages`,
            { method: "POST", body },
            session.token,
          );
          const retry = await apiRequest<{ message: { id: string } }>(
            target,
            `/channels/${session.channelId}/messages`,
            { method: "POST", body },
            session.token,
          );
          sent += 1;
          if (first.body.message.id !== retry.body.message.id) {
            throw new Error("Duplicate retry created two authoritative messages");
          }
          duplicateVerified += 1;
        }
      }
    }
    scenarios.push({
      name: "navigation-search-sync-messaging",
      category: "workload",
      status: "passed",
      durationMs: Math.round(performance.now() - workloadStarted),
      expected: "Mixed user activity completes; duplicate retries are idempotent",
      actual: `${requestLatencies.length} reads, ${sent} sends, ${duplicateVerified} duplicate retries verified`,
      metrics: {
        apiP50Ms: percentile(requestLatencies, 0.5),
        apiP95Ms: percentile(requestLatencies, 0.95),
      },
    });
  } catch (error) {
    scenarios.push({
      name: "navigation-search-sync-messaging",
      category: "workload",
      status: "failed",
      durationMs: Math.round(performance.now() - workloadStarted),
      expected: "Mixed user activity completes; duplicate retries are idempotent",
      actual: `${requestLatencies.length} requests completed`,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  if (mutate) {
    scenarios.push(...(await runCollaborationWorkload(target, sessions, requestLatencies)));
  } else {
    scenarios.push({
      name: "mutating-collaboration-and-transfer",
      category: "workload",
      status: "skipped",
      durationMs: 0,
      expected: "Run only when disposable writes are explicitly enabled",
      actual: "Set ORRBIT_RELIABILITY_MUTATING=true",
    });
  }

  const stormStarted = performance.now();
  try {
    for (const socket of sockets.splice(0)) socket.disconnect();
    for (const session of sessions) {
      if (!session.refreshToken) continue;
      const refreshed = await apiRequest<{
        tokens: { accessToken: string; refreshToken?: string };
      }>(target, "/auth/refresh", {
        method: "POST",
        body: JSON.stringify({ refreshToken: session.refreshToken }),
      });
      session.token = refreshed.body.tokens.accessToken;
      session.refreshToken = refreshed.body.tokens.refreshToken;
    }
    const reconnected = await Promise.all(
      sessions.map((session) => connectSocket(target, session)),
    );
    sockets.push(...reconnected.map((item) => item.socket));
    const stormLatencies = reconnected.map((item) => item.durationMs);
    scenarios.push({
      name: "reconnect-storm",
      category: "connection",
      status: "passed",
      durationMs: Math.round(performance.now() - stormStarted),
      expected: "All devices reconnect without duplicate live sockets",
      actual: `${reconnected.length}/${sessions.length} reconnected after controlled token refresh`,
      metrics: {
        reconnectP50Ms: percentile(stormLatencies, 0.5),
        reconnectP95Ms: percentile(stormLatencies, 0.95),
      },
    });
  } catch (error) {
    scenarios.push({
      name: "reconnect-storm",
      category: "connection",
      status: "failed",
      durationMs: Math.round(performance.now() - stormStarted),
      expected: "All devices reconnect without duplicate live sockets",
      actual: "Reconnect storm did not complete",
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    for (const socket of sockets) socket.disconnect();
  }

  scenarios.push({
    name: "slow-consumer",
    category: "workload",
    status: "skipped",
    durationMs: 0,
    expected: "Run when the proxy-based network profile is configured",
    actual: "Requires a bandwidth/latency proxy; no fake in-process delay is reported",
  });

  const regressions: ReliabilityRun["regressions"] = [];
  const baselinePath = process.env.ORRBIT_RELIABILITY_BASELINE_FILE;
  if (baselinePath) {
    const baseline = JSON.parse(await readFile(resolve(baselinePath), "utf8")) as Record<
      string,
      number
    >;
    const measured = {
      loginP95Ms: percentile(loginLatencies, 0.95),
      apiP95Ms: percentile(requestLatencies, 0.95),
      websocketConnectP95Ms: percentile(connectionLatencies, 0.95),
    };
    for (const [metric, actual] of Object.entries(measured)) {
      const regression = compareBudget(metric, actual, baseline[metric]);
      if (regression) regressions.push(regression);
    }
  }
  await finish("load", environment, target.host, scenarios, regressions);
}

async function waitForHealth(target: URL, timeoutMs = 60_000): Promise<number> {
  const started = performance.now();
  while (performance.now() - started < timeoutMs) {
    try {
      const response = await fetch(new URL("/health", target));
      if (response.ok) return Math.round(performance.now() - started);
    } catch {
      // Expected while a disposable service restarts.
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 500));
  }
  throw new Error("Health recovery timed out");
}

async function runFailure(): Promise<void> {
  const { environment, target } = safety(true);
  const service = args[1];
  if (!["api", "redis", "postgres"].includes(service ?? "")) {
    throw new Error("Failure scenario must be one of: api, redis, postgres");
  }
  if (process.env.ORRBIT_RELIABILITY_COMPOSE_PROJECT !== "orrbit-reliability") {
    throw new Error(
      "Failure injection requires ORRBIT_RELIABILITY_COMPOSE_PROJECT=orrbit-reliability",
    );
  }
  const composeFile = resolve(root, "deploy/reliability/docker-compose.yml");
  const scenarios: ScenarioResult[] = [];
  let connectedSessions: Session[] = [];
  let connectedSockets: Socket[] = [];
  if (process.env.ORRBIT_RELIABILITY_ACCOUNTS_FILE) {
    const fixtureStarted = performance.now();
    try {
      connectedSessions = await loginSessions(target, await loadAccounts(), []);
      for (const session of connectedSessions) {
        connectedSockets.push((await connectSocket(target, session)).socket);
      }
      scenarios.push({
        name: "connected-client-fault-fixture",
        category: "failure-injection",
        status: "passed",
        durationMs: Math.round(performance.now() - fixtureStarted),
        expected: "Distinct authenticated clients are connected before the fault",
        actual: `${connectedSockets.length} clients connected`,
      });
    } catch (error) {
      scenarios.push({
        name: "connected-client-fault-fixture",
        category: "failure-injection",
        status: "failed",
        durationMs: Math.round(performance.now() - fixtureStarted),
        expected: "Distinct authenticated clients are connected before the fault",
        actual: "Client fixture setup failed",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  const faultStarted = performance.now();
  mark(`${service} restart injected`);
  try {
    const restart = await runCommand({
      command: "docker",
      args: ["compose", "-p", "orrbit-reliability", "-f", composeFile, "restart", service!],
      cwd: root,
      timeoutMs: 120_000,
    });
    sanitizedLog.push(...restart.log.map((line) => `[fault:${service}] ${line}`));
    if (restart.exitCode !== 0) throw new Error(restart.log.at(-1) ?? "Docker restart failed");
    const recoveryMs = await waitForHealth(target);
    for (const socket of connectedSockets.splice(0)) socket.disconnect();
    const reconnected = await Promise.all(
      connectedSessions.map((session) => connectSocket(target, session)),
    );
    connectedSockets.push(...reconnected.map(({ socket }) => socket));
    scenarios.push({
      name: `${service}-restart-recovery`,
      category: "failure-injection",
      status: "passed",
      durationMs: Math.round(performance.now() - faultStarted),
      expected: "The disposable stack returns to a health-reporting state without manual cleanup",
      actual: `Health recovered in ${recoveryMs} ms; ${reconnected.length} clients reconnected`,
      metrics: {
        recoveryMs,
        reconnectP95Ms: percentile(
          reconnected.map(({ durationMs }) => durationMs),
          0.95,
        ),
      },
    });
  } catch (error) {
    scenarios.push({
      name: `${service}-restart-recovery`,
      category: "failure-injection",
      status: "failed",
      durationMs: Math.round(performance.now() - faultStarted),
      expected: "The disposable stack returns to a health-reporting state without manual cleanup",
      actual: "Recovery validation failed",
      error: error instanceof Error ? error.message : String(error),
    });
  } finally {
    for (const socket of connectedSockets) socket.disconnect();
    mark(`cleanup: ensuring ${service} is started`);
    const cleanup = await runCommand({
      command: "docker",
      args: ["compose", "-p", "orrbit-reliability", "-f", composeFile, "start", service!],
      cwd: root,
      timeoutMs: 120_000,
    });
    sanitizedLog.push(...cleanup.log.map((line) => `[cleanup:${service}] ${line}`));
    if (cleanup.exitCode !== 0) {
      scenarios.push({
        name: `${service}-cleanup`,
        category: "test-system",
        status: "failed",
        durationMs: cleanup.durationMs,
        expected: "Failure injection is always removed",
        actual: `Cleanup exited ${cleanup.exitCode}`,
        error: cleanup.log.at(-1),
      });
    }
  }
  await finish("failure", environment, target.host, scenarios);
}

async function main(): Promise<void> {
  if (command === "release") return runRelease();
  if (command === "load") return runLoad();
  if (command === "failure") return runFailure();
  console.log(`Usage:
  npm run reliability:release [-- --full]
  npm run reliability:load
  npm run reliability:failure -- <api|redis|postgres>

Required for all runs:
  ORRBIT_RELIABILITY_ENV
  ORRBIT_RELIABILITY_TARGET_URL
  ORRBIT_RELIABILITY_ALLOWED_HOSTS
  ORRBIT_RELIABILITY_ARMED=I_UNDERSTAND_THIS_CREATES_TEST_TRAFFIC`);
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
