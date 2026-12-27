/**
 * Browser sessions: the refresh token travels only in an HttpOnly cookie.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { assertDestructiveTestDatabase } from "../../tests/destructive-test-database.js";
import { readRefreshCookie, webRefreshBody } from "./web-session.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required");
assertDestructiveTestDatabase(testDatabaseUrl);
process.env.DATABASE_URL = testDatabaseUrl;

let prisma: typeof import("../../lib/prisma.js").prisma;
let app: Awaited<ReturnType<typeof import("../../app.js").buildApp>>;
let userId = "";
let email = "";
const password = "Password123!";
const web = { "x-orrbit-client": "web", "content-type": "application/json" };

function setCookie(headers: Record<string, unknown>): string {
  const value = headers["set-cookie"];
  return String(Array.isArray(value) ? value[0] : (value ?? ""));
}

before(async () => {
  ({ prisma } = await import("../../lib/prisma.js"));
  await prisma.installation.upsert({
    where: { id: "default" },
    create: { id: "default", state: "completed", completedAt: new Date() },
    update: { state: "completed", completedAt: new Date() },
  });
  app = await (await import("../../app.js")).buildApp();
  const { hashPassword } = await import("../../lib/password.js");
  const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
  email = `web-${suffix}@example.invalid`;
  const user = await prisma.user.create({
    data: {
      email,
      username: `web_${suffix}`,
      usernameNormalized: `web_${suffix}`,
      passwordHash: await hashPassword(password),
      emailVerifiedAt: new Date(),
    },
  });
  userId = user.id;
});

after(async () => {
  await prisma.user.deleteMany({ where: { id: userId } });
  await app.close();
});

test("the cookie is read only for the web client, and only if well formed", () => {
  const cookie = "a=1; orrbit_refresh=abcdefghijklmnopqrstuvwxyz012345; b=2";
  assert.equal(readRefreshCookie({ cookie }), "abcdefghijklmnopqrstuvwxyz012345");
  assert.equal(readRefreshCookie({ cookie: "orrbit_refresh=bad token" }), null);
  assert.deepEqual(webRefreshBody({ cookie }, {}), {}, "other clients send it in the body");
  assert.deepEqual(webRefreshBody({ cookie, "x-orrbit-client": "web" }, {}), {
    refreshToken: "abcdefghijklmnopqrstuvwxyz012345",
  });
});

test("a browser session keeps its refresh token out of reach of page scripts", async () => {
  const login = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    headers: web,
    payload: { identifier: email, password },
  });
  assert.equal(login.statusCode, 200, login.body);
  const body = login.json() as { tokens: Record<string, string> };
  assert.ok(body.tokens.accessToken);
  assert.equal(body.tokens.refreshToken, undefined, "never in the answer");
  const cookie = setCookie(login.headers);
  assert.match(
    cookie,
    /^orrbit_refresh=[A-Za-z0-9_-]+; Path=\/api\/auth; Max-Age=\d+; HttpOnly; SameSite=Strict$/,
  );
  const jar = cookie.split(";")[0]!;

  // Without the header (as another site would send it), the cookie is ignored.
  const forged = await app.inject({
    method: "POST",
    url: "/api/auth/refresh",
    headers: { cookie: jar, "content-type": "application/json" },
    payload: {},
  });
  assert.equal(forged.statusCode, 400);

  const refreshed = await app.inject({
    method: "POST",
    url: "/api/auth/refresh",
    headers: { ...web, cookie: jar },
    payload: {},
  });
  assert.equal(refreshed.statusCode, 200, refreshed.body);
  assert.equal(
    (refreshed.json() as { tokens: Record<string, string> }).tokens.refreshToken,
    undefined,
  );
  const rotated = setCookie(refreshed.headers).split(";")[0]!;
  assert.notEqual(rotated, jar, "the token rotates");

  // The old token is spent: replaying it fails and the cookie is dropped.
  const replay = await app.inject({
    method: "POST",
    url: "/api/auth/refresh",
    headers: { ...web, cookie: jar },
    payload: {},
  });
  assert.equal(replay.statusCode, 401);
  assert.match(setCookie(replay.headers), /^orrbit_refresh=; .*Max-Age=0/);

  const logout = await app.inject({
    method: "POST",
    url: "/api/auth/logout",
    headers: { ...web, cookie: rotated },
    payload: {},
  });
  assert.equal(logout.statusCode, 204);
  assert.match(setCookie(logout.headers), /Max-Age=0/);
  const afterLogout = await app.inject({
    method: "POST",
    url: "/api/auth/refresh",
    headers: { ...web, cookie: rotated },
    payload: {},
  });
  assert.equal(afterLogout.statusCode, 401);

  const emptyLogout = await app.inject({
    method: "POST",
    url: "/api/auth/logout",
    headers: web,
    payload: {},
  });
  assert.equal(emptyLogout.statusCode, 204);
});

test("other clients still get their refresh token in the answer", async () => {
  const login = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    headers: { "content-type": "application/json" },
    payload: { identifier: email, password },
  });
  assert.equal(login.statusCode, 200, login.body);
  assert.ok((login.json() as { tokens: Record<string, string> }).tokens.refreshToken);
  assert.equal(login.headers["set-cookie"], undefined);
});
