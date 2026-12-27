/**
 * End-to-end test of the desktop app against a real local API and a disposable database.
 *
 * It drives the built Electron app like a person would: connect to an instance, sign in, send
 * a message, restart with the session kept, survive a renderer crash and report it, see a
 * signed update offered then held back by a rollout halt, and read the conversation again
 * with the server down.
 *
 * Run with `npm run test:e2e:desktop`. It needs DATABASE_URL pointing at a database whose name
 * contains "test" (migrated) and Redis. It builds the app with its default instance set to the
 * local test API, so it never talks to a real server; run `npm run build` again afterwards for
 * a normal build. ORRBIT_E2E_SKIP_BUILD=1 reuses the last test build.
 */
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { type AddressInfo, createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { _electron, type ElectronApplication, type Page } from "playwright-core";
import type { DesktopUpdateStatus } from "../../apps/desktop/src/preload/bridge-types.js";

declare global {
  interface Window {
    /** The part of the preload bridge this test calls. */
    orrbit: {
      updates: {
        check(): Promise<DesktopUpdateStatus>;
        getStatus(): Promise<DesktopUpdateStatus>;
      };
      crashReports: {
        get(): Promise<{ pending: Array<{ kind: string }> }>;
      };
    };
  }
}

// npm runs scripts from the repository root.
const repoRoot = resolve(process.cwd());
const desktopDir = join(repoRoot, "apps", "desktop");
const apiDir = join(repoRoot, "apps", "api");
const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
const usable = databaseUrl !== "" && /test/i.test(new URL(databaseUrl).pathname);
const skip = usable ? false : "needs DATABASE_URL on a test-named database";
const apiPort = Number(process.env.ORRBIT_E2E_API_PORT ?? 47123);
const apiUrl = `http://127.0.0.1:${apiPort}`;

const suffix = randomBytes(4).toString("hex");
const account = {
  email: `e2e-${suffix}@test.orrbit.local`,
  username: `e2e_${suffix}`,
  password: `E2e-${randomBytes(12).toString("base64url")}!`,
};
const updateVersion = "99.0.0";

type Prisma = typeof import("../../apps/api/src/lib/prisma.js")["prisma"];
let prisma: Prisma;
let userId = "";
let api: ChildProcess | null = null;
let feed: Server | null = null;
let feedUrl = "";
let userData = "";
let electronApp: ElectronApplication | null = null;
/** The message the first test sends: read again offline by the last one. */
let sentText = "";
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });

async function freePort(): Promise<number> {
  const server = createNetServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((done) => server.close(() => done()));
  return port;
}

async function waitFor<T>(probe: () => Promise<T | null>, what: string, ms = 60_000): Promise<T> {
  const deadline = Date.now() + ms;
  let lastError: unknown = null;
  while (Date.now() < deadline) {
    try {
      const value = await probe();
      if (value !== null) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`Timed out waiting for ${what}${lastError ? `: ${String(lastError)}` : ""}`);
}

function runQuiet(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn(command, args, {
      cwd: repoRoot,
      env,
      stdio: ["ignore", "ignore", "pipe"],
      shell: process.platform === "win32",
      windowsHide: true,
    });
    let stderr = "";
    child.stderr?.on("data", (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-4000);
    });
    child.on("error", fail);
    child.on("exit", (code) =>
      code === 0 ? done() : fail(new Error(`${command} ${args.join(" ")} failed: ${stderr}`)),
    );
  });
}

/** Builds the app with the test API as its default instance (Vite: process env wins). */
async function buildApp(): Promise<void> {
  if (process.env.ORRBIT_E2E_SKIP_BUILD === "1") {
    assert.ok(existsSync(join(desktopDir, "out", "main", "index.js")), "no desktop build to reuse");
    return;
  }
  await runQuiet("npm", ["run", "build", "--workspace", "@orrbit/desktop"], {
    ...process.env,
    VITE_API_URL: apiUrl,
    VITE_SOCKET_URL: apiUrl,
  });
}

async function startApi(): Promise<void> {
  const port = apiPort;
  const taken = await fetch(`${apiUrl}/health`).then(
    () => true,
    () => false,
  );
  assert.equal(taken, false, `port ${port} is already in use (set ORRBIT_E2E_API_PORT)`);
  api = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], {
    cwd: apiDir,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      API_HOST: "127.0.0.1",
      API_PORT: String(port),
      PUBLIC_BASE_URL: apiUrl,
      APP_BASE_URL: apiUrl,
      ORRBIT_DISABLE_RATE_LIMIT: "1",
      // A crash report for one fatal start must not halt anything during the test.
      DESKTOP_HALT_MIN_INSTALLATIONS: "1000",
    },
    stdio: ["ignore", "ignore", "pipe"],
    windowsHide: true,
  });
  let stderr = "";
  api.stderr?.on("data", (chunk) => {
    stderr = `${stderr}${chunk}`.slice(-4000);
  });
  await waitFor(
    async () => {
      if (api?.exitCode !== null) throw new Error(`API exited: ${stderr}`);
      const response = await fetch(`${apiUrl}/health`).catch(() => null);
      return response?.ok ? true : null;
    },
    "the API",
    90_000,
  );
}

/** The signed update feed: one manifest offering `updateVersion` to everyone at once. */
async function startFeed(): Promise<void> {
  const { createDesktopManifest, signDesktopManifest } = await import(
    "../desktop/release.mjs" as string
  );
  const port = await freePort();
  feedUrl = `http://127.0.0.1:${port}/manifest.json`;
  const manifest = signDesktopManifest(
    createDesktopManifest({
      channel: "stable",
      currentVersion: "0.0.1",
      version: updateVersion,
      notes: ["End-to-end test release"],
      downloadUrl: `http://127.0.0.1:${port}/Orrbit-Setup-${updateVersion}.exe`,
      sha256: "0".repeat(64),
      signature: null,
      packageSizeBytes: 1,
    }),
    keys.privateKey,
  );
  feed = createServer((request, response) => {
    if (request.url?.startsWith("/manifest.json")) {
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify(manifest));
      return;
    }
    response.writeHead(404).end();
  });
  await new Promise<void>((done) => feed?.listen(port, "127.0.0.1", done));
}

async function seed(): Promise<void> {
  process.env.DATABASE_URL = databaseUrl;
  ({ prisma } = await import("../../apps/api/src/lib/prisma.js"));
  const { hashPassword } = await import("../../apps/api/src/lib/password.js");
  const { ensureBuiltinInstanceRoles } = await import(
    "../../apps/api/src/modules/instance-admin/instance-roles.seed.js"
  );
  const { createWorkspace } = await import(
    "../../apps/api/src/modules/workspaces/workspace.service.js"
  );
  await ensureBuiltinInstanceRoles();
  await prisma.installation.upsert({
    where: { id: "default" },
    create: { id: "default", state: "completed", registrationPolicy: "disabled" },
    update: { state: "completed" },
  });
  const user = await prisma.user.create({
    data: {
      email: account.email,
      username: account.username,
      usernameNormalized: account.username,
      displayName: "End To End",
      passwordHash: await hashPassword(account.password),
      emailVerified: true,
      emailVerifiedAt: new Date(),
      onboardingCompletedAt: new Date(),
      onboardingVersion: 1,
    },
  });
  userId = user.id;
  await createWorkspace(userId, { name: `E2E ${suffix}` });
}

async function launch(): Promise<Page> {
  const require = createRequire(join(repoRoot, "package.json"));
  electronApp = await _electron.launch({
    executablePath: require("electron") as unknown as string,
    args: [desktopDir, `--user-data-dir=${userData}`, "--lang=en-US"],
    cwd: desktopDir,
    env: {
      ...process.env,
      ORRBIT_DESKTOP_UPDATE_FEED_URL: feedUrl,
      ORRBIT_DESKTOP_UPDATE_PUBLIC_KEY: keys.publicKey.export({
        type: "spki",
        format: "pem",
      }) as string,
      ORRBIT_DESKTOP_HEALTH_URL: `${apiUrl}/api/desktop-health`,
    },
    timeout: 60_000,
  });
  const page = await electronApp.firstWindow();
  await page.waitForSelector("#root > *", { timeout: 60_000 });
  return page;
}

async function quit(): Promise<void> {
  const current = electronApp;
  electronApp = null;
  if (!current) return;
  await Promise.race([current.close(), new Promise((done) => setTimeout(done, 15_000))]).catch(
    () => undefined,
  );
  try {
    current.process().kill();
  } catch {
    // Already gone.
  }
}

function composer(page: Page) {
  // A combobox: it suggests @mentions while typing.
  return page.getByRole("combobox", { name: "Message", exact: true });
}

/** Opens #general wherever the app landed after sign-in (Home lists the workspace). */
async function openGeneral(page: Page): Promise<void> {
  await waitFor(
    async () => {
      if (await composer(page).isVisible()) return true;
      const channel = page.getByText("general", { exact: true }).first();
      if (await channel.isVisible()) {
        await channel.click();
        return null;
      }
      const workspace = page.getByText(`E2E ${suffix}`, { exact: true }).first();
      if (await workspace.isVisible()) await workspace.click();
      return null;
    },
    "#general",
    30_000,
  );
}

/** With ORRBIT_E2E_ARTIFACTS set, keeps a screenshot and the screen text of every test. */
afterEach(async (context) => {
  const dir = process.env.ORRBIT_E2E_ARTIFACTS;
  if (!dir || !electronApp) return;
  await mkdir(dir, { recursive: true });
  const name = context.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  for (const [index, page] of electronApp.windows().entries()) {
    await page.screenshot({ path: join(dir, `${name}-${index}.png`) }).catch(() => undefined);
    const text = await page.evaluate(() => document.body.innerText).catch(() => "");
    await writeFile(join(dir, `${name}-${index}.txt`), text).catch(() => undefined);
  }
});

before(async () => {
  if (skip) return;
  userData = await mkdtemp(join(tmpdir(), "orrbit-e2e-"));
  await seed();
  await Promise.all([startApi(), buildApp()]);
  await startFeed();
});

after(async () => {
  await quit();
  if (api && api.exitCode === null) api.kill();
  await new Promise<void>((done) => (feed ? feed.close(() => done()) : done()));
  if (prisma && userId) {
    await prisma.desktopRolloutHalt.deleteMany({ where: { version: updateVersion } });
    await prisma.workspace.deleteMany({ where: { ownerId: userId } });
    await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    await prisma.$disconnect();
  }
  if (userData) await rm(userData, { recursive: true, force: true, maxRetries: 5 });
});

test("connect, sign in and send a message", { skip, timeout: 180_000 }, async () => {
  const page = await launch();
  const manual = page.getByRole("button", { name: "Enter address manually" });
  const email = page.getByLabel("Email address");
  await waitFor(
    async () => ((await manual.isVisible()) || (await email.isVisible()) ? true : null),
    "the first screen",
  );
  if (await manual.isVisible()) {
    await manual.click();
    await page.getByLabel("Instance address").fill(apiUrl);
    await page.getByRole("button", { name: "Connect", exact: true }).click();
  }
  await waitFor(async () => {
    if (await email.isVisible()) return true;
    const signIn = page.getByRole("button", { name: "Sign in", exact: true });
    if (await signIn.isVisible()) await signIn.click();
    return null;
  }, "the sign-in form");
  await email.fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  await openGeneral(page);
  const text = `Hello from the end-to-end test ${randomUUID()}`;
  sentText = text;
  await composer(page).fill(text);
  await composer(page).press("Enter");
  await page.getByText(text).waitFor({ timeout: 20_000 });
  // Content is stored encrypted: the author's one message is enough.
  const stored = await waitFor(
    async () => ((await prisma.message.count({ where: { authorId: userId } })) === 1 ? true : null),
    "the message in the database",
    20_000,
  );
  assert.ok(stored);
});

test("a restart keeps the session", { skip, timeout: 120_000 }, async () => {
  await quit();
  const page = await launch();
  await openGeneral(page);
  assert.equal(await page.getByLabel("Password", { exact: true }).isVisible(), false);
});

/**
 * Runs a script in the main window through the main process. Playwright keeps a crashed page
 * dead even after the app reloads it, so the crash test reads the reloaded window this way.
 */
async function inMainWindow<T>(script: string): Promise<T | null> {
  assert.ok(electronApp);
  const run = electronApp.evaluate(({ BrowserWindow }, code) => {
    const win = BrowserWindow.getAllWindows().find((item) => !item.isDestroyed());
    if (!win || win.webContents.isCrashed() || win.webContents.isLoading()) return null;
    return win.webContents.executeJavaScript(code, true);
  }, script) as Promise<T | null>;
  // A window that is reloading can leave the call pending: try again later instead.
  return Promise.race([run, new Promise<null>((done) => setTimeout(() => done(null), 5_000))]);
}

test("a renderer crash recovers and can be reported", { skip, timeout: 120_000 }, async () => {
  assert.ok(electronApp);
  await electronApp.evaluate(({ BrowserWindow }) => {
    const [win] = BrowserWindow.getAllWindows().filter((item) => !item.isDestroyed());
    win?.webContents.forcefullyCrashRenderer();
  });
  // The app reloads the window and asks whether to send the report.
  await waitFor(
    () =>
      inMainWindow<boolean>(
        `document.body.innerText.includes("Orrbit ran into a problem") || null`,
      ),
    "the crash report prompt",
  );
  const pending = await inMainWindow<string[]>(
    "window.orrbit.crashReports.get().then((status) => status.pending.map((report) => report.kind))",
  );
  assert.ok(pending?.includes("renderer-gone"), `pending reports: ${pending?.join(", ")}`);
  const clicked = await inMainWindow<boolean>(`(() => {
    const button = [...document.querySelectorAll("button")].find((item) => item.innerText.trim() === "Send");
    button?.click();
    return Boolean(button);
  })()`);
  assert.equal(clicked, true, "the prompt has a Send button");

  const healthState = JSON.parse(await readFile(join(userData, "desktop-health.json"), "utf8"));
  const installationId: string | null = healthState.installationId ?? null;
  assert.ok(installationId, "the profile has an installation id");
  const { installationHash } = await import(
    "../../apps/api/src/modules/desktop-health/desktop-health.service.js"
  );
  const report = await waitFor(
    () =>
      prisma.desktopCrashReport.findFirst({
        where: { installationHash: installationHash(installationId), kind: "renderer-gone" },
      }),
    "the crash report on the server",
    20_000,
  );
  assert.equal(report.process, "renderer");
  await prisma.desktopCrashReport.deleteMany({
    where: { installationHash: installationHash(installationId) },
  });
  // Still signed in after the reload.
  const screen = await inMainWindow<string>("document.body.innerText");
  assert.ok(screen && !screen.includes("Sign in securely"), "the reloaded window kept the session");
});

test("a signed update is offered, and held back once halted", {
  skip,
  timeout: 120_000,
}, async () => {
  await quit();
  const page = await launch();
  const check = () => page.evaluate(() => window.orrbit.updates.check());
  // The renderer crash was reported once: its minidump does not come back as another crash.
  const pendingKinds = await page.evaluate(() =>
    window.orrbit.crashReports.get().then((status) => status.pending.map((report) => report.kind)),
  );
  assert.deepEqual(pendingKinds, []);

  const offered = await check();
  assert.equal(offered.latestVersion, updateVersion);
  assert.equal(offered.lastError ?? null, null);

  // The app may start downloading on its own; a check during a download returns the status as is.
  await waitFor(
    () =>
      page
        .evaluate(() => window.orrbit.updates.getStatus())
        .then((status) =>
          ["checking", "downloading", "verifying"].includes(status.downloadPhase) ? null : true,
        ),
    "the automatic download to settle",
  );
  await prisma.desktopRolloutHalt.create({
    data: { channel: offered.channel, version: updateVersion, reason: "manual", detail: "e2e" },
  });
  const held = await check();
  const rollout = await fetch(
    `${apiUrl}/api/desktop-health/rollout?channel=${offered.channel}`,
  ).then((response) => response.text());
  assert.notEqual(
    held.latestVersion,
    updateVersion,
    JSON.stringify({ channel: offered.channel, hold: held.rolloutHold ?? null, rollout }),
  );
  assert.equal(held.rolloutHold?.reason, "halted");
});

test("with the server down, a restart shows the conversation this computer kept", {
  skip,
  timeout: 180_000,
}, async () => {
  assert.ok(sentText, "the first test sent a message");
  // Quitting lets the local core save its files.
  await quit();
  const dir = join(userData, "local-core");
  const cacheFile = await waitFor(
    async () => (await readdir(dir)).find((name) => name.endsWith(".cache.bin")) ?? null,
    "the kept conversations on disk",
    20_000,
  );
  const raw = await readFile(join(dir, cacheFile));
  assert.equal(raw.subarray(0, 5).toString("latin1"), "ORLX1", "encrypted");
  assert.equal(raw.includes(Buffer.from(sentText)), false, "no message in plain text on disk");

  api?.kill();
  await waitFor(
    async () =>
      (await fetch(`${apiUrl}/health`).then(
        () => false,
        () => true,
      ))
        ? true
        : null,
    "the API to stop",
  );
  const page = await launch();
  await openGeneral(page);
  await page.getByText(sentText).waitFor({ timeout: 30_000 });
});

test("a message deleted while the app was closed leaves the kept conversation", {
  skip,
  timeout: 180_000,
}, async () => {
  assert.ok(sentText, "the first test sent a message");
  await quit();
  await startApi();
  // Deleted for everyone while this computer was away: its kept copy still has it.
  const deleted = await prisma.message.updateMany({
    where: { authorId: userId, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  assert.equal(deleted.count, 1);
  const page = await launch();
  await openGeneral(page);
  await waitFor(
    async () => ((await page.getByText(sentText).count()) === 0 ? true : null),
    "the deleted message to go",
    30_000,
  );
});
