/**
 * End-to-end test of the web client against a real local API and a disposable database.
 *
 * A small server plays Caddy's part: /app/ serves the web build (with the page fallback),
 * everything else, WebSockets included, goes to the API. A plain Chromium window (Electron
 * with no preload: nothing but the page) signs in, sends a message, reloads with the session
 * kept, and signs out.
 *
 * Run with `npm run test:e2e:web`. Same needs as the desktop test: DATABASE_URL on a database
 * whose name contains "test" (migrated) and Redis. ORRBIT_E2E_SKIP_BUILD=1 reuses out/web.
 * ORRBIT_E2E_ARTIFACTS=<dir> keeps a screenshot and the screen text of every test, and
 * ORRBIT_E2E_VIEWPORT=390x844 opens the window at that size (a phone, say).
 */
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, request as httpRequest, type Server } from "node:http";
import { createRequire } from "node:module";
import { type AddressInfo, connect } from "node:net";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { _electron, type ElectronApplication, type Page } from "playwright-core";

declare global {
  interface Window {
    /** The part of the web bridge this test calls. */
    orrbit: { session: { logout(): Promise<void> } };
  }
}

const repoRoot = resolve(process.cwd());
const webDir = join(repoRoot, "apps", "desktop", "out", "web");
const apiDir = join(repoRoot, "apps", "api");
const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
const usable = databaseUrl !== "" && /test/i.test(new URL(databaseUrl).pathname);
const skip = usable ? false : "needs DATABASE_URL on a test-named database";
const apiPort = Number(process.env.ORRBIT_E2E_WEB_API_PORT ?? 47124);
const apiUrl = `http://127.0.0.1:${apiPort}`;

const suffix = randomBytes(4).toString("hex");
const account = {
  email: `web-e2e-${suffix}@test.orrbit.local`,
  username: `web_e2e_${suffix}`,
  password: `Web-${randomBytes(12).toString("base64url")}!`,
};

type Prisma = typeof import("../../apps/api/src/lib/prisma.js")["prisma"];
let prisma: Prisma;
let userId = "";
let api: ChildProcess | null = null;
let site: Server | null = null;
let siteUrl = "";
let profile = "";
let browser: ElectronApplication | null = null;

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

async function buildWeb(): Promise<void> {
  if (process.env.ORRBIT_E2E_SKIP_BUILD === "1") {
    assert.ok(existsSync(join(webDir, "index.html")), "no web build to reuse");
    return;
  }
  await new Promise<void>((done, fail) => {
    const child = spawn("npm", ["run", "build:web"], {
      cwd: repoRoot,
      stdio: ["ignore", "ignore", "pipe"],
      shell: process.platform === "win32",
      windowsHide: true,
    });
    let stderr = "";
    child.stderr?.on("data", (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-4000);
    });
    child.on("error", fail);
    child.on("exit", (code) => (code === 0 ? done() : fail(new Error(stderr))));
  });
}

async function startApi(): Promise<void> {
  const taken = await fetch(`${apiUrl}/health`).then(
    () => true,
    () => false,
  );
  assert.equal(taken, false, `port ${apiPort} is already in use (set ORRBIT_E2E_WEB_API_PORT)`);
  api = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], {
    cwd: apiDir,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      API_HOST: "127.0.0.1",
      API_PORT: String(apiPort),
      ORRBIT_DISABLE_RATE_LIMIT: "1",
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

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".json": "application/json",
};

/** Caddy's part: the web build at /app/, the API (and its WebSockets) everywhere else. */
async function startSite(): Promise<void> {
  site = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://site");
    if (url.pathname === "/app") {
      res.writeHead(308, { Location: "/app/" }).end();
      return;
    }
    if (url.pathname.startsWith("/app/")) {
      const relative = normalize(decodeURIComponent(url.pathname.slice(5))).replace(/^[/\\]+/, "");
      let file = join(webDir, relative);
      if (!file.startsWith(webDir) || !existsSync(file) || extname(file) === "") {
        file = join(webDir, "index.html");
      }
      res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" });
      res.end(await readFile(file));
      return;
    }
    const upstream = httpRequest(
      { host: "127.0.0.1", port: apiPort, path: req.url, method: req.method, headers: req.headers },
      (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(res);
      },
    );
    upstream.on("error", () => res.writeHead(502).end());
    req.pipe(upstream);
  });
  site.on("upgrade", (req, socket, head) => {
    const upstream = connect(apiPort, "127.0.0.1", () => {
      const lines = [`${req.method} ${req.url} HTTP/1.1`];
      for (let index = 0; index < req.rawHeaders.length; index += 2) {
        lines.push(`${req.rawHeaders[index]}: ${req.rawHeaders[index + 1]}`);
      }
      upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
      if (head.length > 0) upstream.write(head);
      upstream.pipe(socket).pipe(upstream);
    });
    upstream.on("error", () => socket.destroy());
    socket.on("error", () => upstream.destroy());
  });
  await new Promise<void>((done) => site?.listen(0, "127.0.0.1", done));
  siteUrl = `http://localhost:${(site.address() as AddressInfo).port}`;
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
      displayName: "Web End To End",
      passwordHash: await hashPassword(account.password),
      emailVerified: true,
      emailVerifiedAt: new Date(),
      onboardingCompletedAt: new Date(),
      onboardingVersion: 1,
    },
  });
  userId = user.id;
  await createWorkspace(userId, { name: `Web E2E ${suffix}` });
}

const viewport = (() => {
  const [width, height] = (process.env.ORRBIT_E2E_VIEWPORT ?? "1280x800").split("x").map(Number);
  return { width: width || 1280, height: height || 800 };
})();

/** With ORRBIT_E2E_ARTIFACTS set, keeps a screenshot and the screen text of every test. */
afterEach(async (context) => {
  const dir = process.env.ORRBIT_E2E_ARTIFACTS;
  if (!dir || !browser) return;
  await mkdir(dir, { recursive: true });
  const name = context.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  for (const [index, page] of browser.windows().entries()) {
    await page.screenshot({ path: join(dir, `${name}-${index}.png`) }).catch(() => undefined);
    const text = await page.evaluate(() => document.body.innerText).catch(() => "");
    await writeFile(join(dir, `${name}-${index}.txt`), text).catch(() => undefined);
  }
});

/** A plain browser window: sandboxed, no preload, so the page has only what a browser gives. */
async function open(): Promise<Page> {
  const require = createRequire(join(repoRoot, "package.json"));
  const main = join(profile, "browser.cjs");
  await writeFile(
    main,
    `const { app, BrowserWindow } = require("electron");
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: ${viewport.width},
    height: ${viewport.height},
    useContentSize: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  win.loadURL(${JSON.stringify(`${siteUrl}/app/`)});
});`,
  );
  browser = await _electron.launch({
    executablePath: require("electron") as unknown as string,
    args: [main, `--user-data-dir=${join(profile, "data")}`, "--lang=en-US"],
    timeout: 60_000,
  });
  const page = await browser.firstWindow();
  await page.waitForSelector("#root > *", { timeout: 60_000 });
  return page;
}

async function close(): Promise<void> {
  const current = browser;
  browser = null;
  if (!current) return;
  await Promise.race([current.close(), new Promise((done) => setTimeout(done, 10_000))]).catch(
    () => undefined,
  );
  try {
    current.process().kill();
  } catch {
    // Already gone.
  }
}

function composer(page: Page) {
  return page.getByRole("combobox", { name: "Message", exact: true });
}

async function openGeneral(page: Page): Promise<void> {
  await waitFor(
    async () => {
      if (await composer(page).isVisible()) return true;
      const channel = page.getByText("general", { exact: true }).first();
      if (await channel.isVisible()) {
        await channel.click();
        return null;
      }
      const workspace = page.getByText(`Web E2E ${suffix}`, { exact: true }).first();
      if (await workspace.isVisible()) await workspace.click();
      return null;
    },
    "#general",
    30_000,
  );
}

before(async () => {
  if (skip) return;
  profile = await mkdtemp(join(tmpdir(), "orrbit-web-e2e-"));
  await seed();
  await Promise.all([startApi(), buildWeb()]);
  await startSite();
});

after(async () => {
  await close();
  if (api && api.exitCode === null) api.kill();
  await new Promise<void>((done) => (site ? site.close(() => done()) : done()));
  if (prisma && userId) {
    await prisma.workspace.deleteMany({ where: { ownerId: userId } });
    await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    await prisma.$disconnect();
  }
  if (profile) await rm(profile, { recursive: true, force: true, maxRetries: 5 });
});

test("sign in from a browser and send a message", { skip, timeout: 180_000 }, async () => {
  const page = await open();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.platform), "web");
  const email = page.getByLabel("Email address");
  await email.waitFor({ timeout: 60_000 });
  // The web client belongs to the server that serves it.
  assert.equal(await page.getByRole("button", { name: "Use another instance" }).count(), 0);
  await email.fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  await openGeneral(page);
  const text = `Hello from the browser ${randomUUID()}`;
  await composer(page).fill(text);
  await composer(page).press("Enter");
  await page.getByText(text).waitFor({ timeout: 20_000 });
  await waitFor(
    async () => ((await prisma.message.count({ where: { authorId: userId } })) === 1 ? true : null),
    "the message in the database",
    20_000,
  );
  // The refresh token is a cookie the page cannot read.
  assert.equal(await page.evaluate(() => document.cookie), "");
  const cookies = await page.context().cookies();
  const refresh = cookies.find((cookie) => cookie.name === "orrbit_refresh");
  assert.ok(refresh, "the session cookie is set");
  assert.equal(refresh.httpOnly, true);
  assert.equal(refresh.sameSite, "Strict");
  assert.equal(refresh.path, "/api/auth");
});

test("the web client is installable and keeps only its own files", {
  skip,
  timeout: 120_000,
}, async () => {
  const page = browser ? (await browser.windows())[0]! : await open();
  const manifest = await page.evaluate(async () => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    return link ? ((await (await fetch(link.href)).json()) as Record<string, unknown>) : null;
  });
  assert.ok(manifest, "the page links a manifest");
  assert.equal(manifest.start_url, "/app/");
  assert.equal(manifest.display, "standalone");
  const icons = manifest.icons as Array<{ src: string; sizes: string }>;
  assert.ok(icons.some((icon) => icon.sizes === "512x512"));
  for (const icon of icons) {
    const ok = await page.evaluate(async (src) => (await fetch(src)).ok, icon.src);
    assert.ok(ok, `${icon.src} is served`);
  }

  // The service worker takes the page over after a reload; the app still works through it.
  await page.reload();
  await waitFor(
    () => page.evaluate(() => (navigator.serviceWorker.controller ? true : null)),
    "the service worker",
  );
  await openGeneral(page);
  const kept = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) urls.push(request.url);
    }
    return urls.map((url) => new URL(url).pathname);
  });
  assert.ok(
    kept.some((path) => path.startsWith("/app/assets/")),
    "assets are kept",
  );
  assert.deepEqual(
    kept.filter((path) => !path.startsWith("/app/")),
    [],
    "nothing outside the app (API, media) is kept",
  );
});

test("on a phone, one pane at a time", { skip, timeout: 120_000 }, async () => {
  assert.ok(browser);
  const page = (await browser.windows())[0]!;
  const resize = (width: number, height: number) =>
    browser!.evaluate(
      ({ BrowserWindow }, size) =>
        BrowserWindow.getAllWindows()[0]?.setContentSize(size[0], size[1]),
      [width, height] as const,
    );
  const back = page.getByRole("button", { name: "Back", exact: true });
  const channelInList = page.locator("aside.ops-desk").getByText("general", { exact: true });
  try {
    await resize(390, 844);
    await openGeneral(page);
    // The conversation alone, with a way back.
    await back.waitFor({ timeout: 10_000 });
    assert.equal(await channelInList.isVisible(), false, "the channel list is out of the way");
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      true,
      "nothing overflows sideways",
    );
    await back.click();
    await channelInList.waitFor({ timeout: 10_000 });
    assert.equal(await composer(page).isVisible(), false, "the list alone");
  } finally {
    await resize(viewport.width, viewport.height);
  }
  // Wide again: both, and no back button.
  await openGeneral(page);
  if (viewport.width >= 768) {
    assert.equal(await back.isVisible(), false);
    assert.equal(await channelInList.isVisible(), true);
  }
});

test("a reload keeps the session, and signing out ends it", {
  skip,
  timeout: 120_000,
}, async () => {
  const page = browser ? (await browser.windows())[0]! : await open();
  await page.reload();
  await openGeneral(page);
  assert.equal(await page.getByLabel("Password", { exact: true }).isVisible(), false);

  // Sign out through the bridge, as the account menu does.
  await page.evaluate(() => window.orrbit.session.logout());
  await page.reload();
  await page.getByLabel("Email address").waitFor({ timeout: 30_000 });
  const sessions = await prisma.userSession.count({ where: { userId, revokedAt: null } });
  assert.equal(sessions, 0, "the server session is revoked");
});
