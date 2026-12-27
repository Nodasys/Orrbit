import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { directParticipantKey } from "@orrbit/shared";
import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import { assertDestructiveTestDatabase } from "../../tests/destructive-test-database.js";
import { registerSession, unregisterSession } from "../../websocket/presence.js";
import {
  clearListening,
  getListening,
  getListeningArtwork,
  lookupListening,
  setListening,
} from "../presence/listening.service.js";
import { getCompactProfile } from "../profile/profile.service.js";
import {
  completeLink,
  listMine,
  listProviders,
  listVisible,
  setVisible,
  startLink,
  unlink,
} from "./connections.service.js";

assertDestructiveTestDatabase();

async function makeUser(label: string, suffix: string, privacy: Record<string, string> = {}) {
  return prisma.user.create({
    data: {
      email: `link-${label}-${suffix}@example.invalid`,
      username: `ln_${label}_${suffix}`,
      usernameNormalized: `ln_${label}_${suffix}`,
      displayName: label,
      passwordHash: "integration-test-only",
      preference: { create: { preferences: { privacy } } },
    },
  });
}

async function setPrivacy(userId: string, privacy: Record<string, string>) {
  await prisma.userPreference.update({ where: { userId }, data: { preferences: { privacy } } });
}

async function makeContacts(a: string, b: string) {
  await prisma.contactRelationship.create({
    data: {
      pairKey: directParticipantKey(a, b),
      ownerId: a,
      peerId: b,
      status: "accepted",
      acceptedAt: new Date(),
    },
  });
}

/** Plays Steam's part: the check_authentication answer and the public profile. */
function fakeSteam(valid: boolean) {
  const original = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(`${init?.method ?? "GET"} ${url}`);
    if (url === "https://steamcommunity.com/openid/login") {
      return new Response(`ns:http://specs.openid.net/auth/2.0\nis_valid:${valid}\n`);
    }
    if (url.startsWith("https://steamcommunity.com/profiles/")) {
      return new Response("<profile><steamID><![CDATA[Gaben Fan]]></steamID></profile>");
    }
    return new Response("unexpected", { status: 500 });
  }) as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = original) };
}

function steamAnswer(startUrl: string, steamId: string): Record<string, string> {
  const returnTo = new URL(startUrl).searchParams.get("openid.return_to") ?? "";
  const state = new URL(returnTo).searchParams.get("state") ?? "";
  const claimed = `https://steamcommunity.com/openid/id/${steamId}`;
  return {
    state,
    "openid.ns": "http://specs.openid.net/auth/2.0",
    "openid.mode": "id_res",
    "openid.op_endpoint": "https://steamcommunity.com/openid/login",
    "openid.claimed_id": claimed,
    "openid.identity": claimed,
    "openid.return_to": returnTo,
    "openid.response_nonce": "2026-12-22T12:00:00Zabc",
    "openid.assoc_handle": "1234567890",
    "openid.signed": "signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle",
    "openid.sig": "c2lnbmF0dXJl",
  };
}

test("linking a Steam account, who sees it, and taking it back", async () => {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const [alice, bob, carol] = await Promise.all([
    makeUser("alice", suffix, { whoCanSeeConnections: "contacts" }),
    makeUser("bob", suffix),
    makeUser("carol", suffix),
  ]);
  await makeContacts(alice.id, bob.id);
  const steamId = `7656119${String(Date.now()).slice(-10)}`;
  const steam = fakeSteam(true);

  try {
    assert.equal(listProviders().find((p) => p.provider === "steam")?.available, true);
    // Whatever this machine's .env says, a service without keys must refuse to start.
    const discordId = env.DISCORD_CLIENT_ID;
    env.DISCORD_CLIENT_ID = undefined;
    try {
      assert.equal(listProviders().find((p) => p.provider === "discord")?.available, false);
      await assert.rejects(startLink(alice.id, "discord"), /not set up/);
    } finally {
      env.DISCORD_CLIENT_ID = discordId;
    }

    const url = await startLink(alice.id, "steam");
    assert.match(url, /^https:\/\/steamcommunity\.com\/openid\/login\?/);
    const answer = steamAnswer(url, steamId);

    // A forged return address is refused before Steam is even asked.
    const forged = { ...answer, "openid.return_to": "https://evil.example/callback" };
    const replayUrl = await startLink(alice.id, "steam");
    const forgedOutcome = await completeLink("steam", {
      ...forged,
      state: steamAnswer(replayUrl, steamId).state,
    });
    assert.deepEqual(forgedOutcome, { ok: false, reason: "invalid" });

    const outcome = await completeLink("steam", answer);
    assert.equal(outcome.ok, true);
    assert.ok(outcome.ok && outcome.account.username === "Gaben Fan");
    assert.ok(
      steam.calls.some((call) => call.startsWith("POST https://steamcommunity.com/openid")),
    );

    // The same answer cannot be used twice.
    assert.deepEqual(await completeLink("steam", answer), { ok: false, reason: "expired" });

    // Another Orrbit account cannot claim the same Steam account.
    const bobUrl = await startLink(bob.id, "steam");
    assert.deepEqual(await completeLink("steam", steamAnswer(bobUrl, steamId)), {
      ok: false,
      reason: "taken",
    });

    const [mine] = await listMine(alice.id);
    assert.equal(mine?.provider, "steam");
    assert.equal(mine?.profileUrl, `https://steamcommunity.com/profiles/${steamId}`);

    assert.equal((await listVisible(bob.id, alice.id)).length, 1, "contacts may see it");
    assert.equal((await listVisible(carol.id, alice.id)).length, 0, "strangers may not");
    const profile = await getCompactProfile(bob.id, alice.id);
    assert.equal(profile.linkedAccounts[0]?.username, "Gaben Fan");

    await setVisible(alice.id, mine!.id, false);
    assert.equal((await listVisible(bob.id, alice.id)).length, 0, "hidden from the profile");
    assert.equal((await listMine(alice.id)).length, 1, "but still linked");

    await assert.rejects(unlink(bob.id, mine!.id), /not found/i);
    await unlink(alice.id, mine!.id);
    assert.equal((await listMine(alice.id)).length, 0);
  } finally {
    steam.restore();
    await prisma.linkedAccount.deleteMany({ where: { userId: { in: [alice.id, bob.id] } } });
    await prisma.contactRelationship.deleteMany({
      where: { OR: [{ ownerId: alice.id }, { peerId: alice.id }] },
    });
    await prisma.user.deleteMany({ where: { id: { in: [alice.id, bob.id, carol.id] } } });
  }
});

test("Steam answers that Steam does not vouch for are refused", async () => {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const alice = await makeUser("forged", suffix);
  const steam = fakeSteam(false);
  try {
    const url = await startLink(alice.id, "steam");
    const outcome = await completeLink("steam", steamAnswer(url, "76561190000000001"));
    assert.deepEqual(outcome, { ok: false, reason: "invalid" });
    assert.equal((await listMine(alice.id)).length, 0);
  } finally {
    steam.restore();
    await prisma.user.delete({ where: { id: alice.id } });
  }
});

test("a cover is stored once per track and fetched by id", async () => {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const dj = await makeUser("cover", suffix);
  // Smallest thing that passes for a JPEG: the start-of-image marker and a few bytes.
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Buffer.from(suffix)]);
  const artwork = `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  const track = {
    appKey: "spotify",
    appName: "Spotify",
    title: "La Javanaise",
    artist: "Serge Gainsbourg",
    album: "",
    durationMs: 140_000,
    positionMs: 1_000,
    paused: false,
  };
  let artworkId: string | null = null;
  try {
    const first = await setListening(dj.id, { ...track, artwork });
    artworkId = first.artworkId;
    assert.match(artworkId ?? "", /^[a-f0-9]{32}$/);
    assert.equal(await getListeningArtwork(artworkId!), artwork, "served back as sent");

    const later = await setListening(dj.id, { ...track, positionMs: 30_000 });
    assert.equal(later.artworkId, artworkId, "updates without a cover keep the track's cover");

    const next = await setListening(dj.id, { ...track, title: "Couleur café" });
    assert.equal(next.artworkId, null, "a new track without a cover has none");

    const notJpeg = `data:image/jpeg;base64,${Buffer.from("<svg/>").toString("base64")}`;
    const bad = await setListening(dj.id, { ...track, artwork: notJpeg });
    assert.equal(bad.artworkId, null, "only real JPEG data is kept");

    const removed = await setListening(dj.id, { ...track, artwork: null });
    assert.equal(removed.artworkId, null, "null removes the cover");
  } finally {
    await redis.del(`orrbit:listening:${dj.id}`);
    if (artworkId) await redis.del(`orrbit:listening-art:${artworkId}`);
    await redis.del(`rate:listening-art:${dj.id}`);
    await prisma.user.delete({ where: { id: dj.id } });
  }
});

test("what someone listens to follows their privacy and presence", async () => {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const [dj, friend, stranger] = await Promise.all([
    makeUser("dj", suffix, { whoCanSeeOnlineStatus: "contacts", whoCanSeeListening: "contacts" }),
    makeUser("friend", suffix),
    makeUser("stranger", suffix),
  ]);
  await makeContacts(dj.id, friend.id);
  const sessionId = `test-${suffix}`;
  await registerSession(dj.id, sessionId);

  try {
    const track = {
      appKey: "spotify",
      appName: "Spotify",
      title: "Aux armes et caetera",
      artist: "Serge Gainsbourg",
      album: "Aux armes et caetera",
      durationMs: 181_000,
      positionMs: 60_000,
      paused: false,
    };
    const first = await setListening(dj.id, track);
    assert.ok(first.startedAt);
    assert.ok(first.positionMs !== null && Math.abs(first.positionMs - 60_000) < 500);
    const again = await setListening(dj.id, { ...track, positionMs: 60_400 });
    assert.equal(again.startedAt, first.startedAt, "small drifts keep the same start");

    const seeked = await setListening(dj.id, { ...track, positionMs: 120_000 });
    assert.notEqual(seeked.startedAt, first.startedAt, "a jump in the track moves the bar");
    assert.ok(seeked.positionMs !== null && Math.abs(seeked.positionMs - 120_000) < 500);

    const paused = await setListening(dj.id, { ...track, positionMs: 121_000, paused: true });
    assert.equal(paused.paused, true);
    assert.equal(paused.positionMs, 121_000, "a paused track stays where it stopped");
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal((await getListening(dj.id, dj.id))?.positionMs, 121_000);

    const resumed = await setListening(dj.id, { ...track, positionMs: null });
    assert.equal(resumed.paused, false);
    assert.ok(resumed.positionMs !== null && Math.abs(resumed.positionMs - 121_000) < 500);

    assert.equal((await getListening(friend.id, dj.id))?.title, "Aux armes et caetera");
    assert.equal(await getListening(stranger.id, dj.id), null);
    assert.deepEqual(Object.keys(await lookupListening(friend.id, [dj.id, stranger.id])), [dj.id]);
    assert.equal((await getCompactProfile(friend.id, dj.id)).listening?.artist, "Serge Gainsbourg");

    await setPrivacy(dj.id, { whoCanSeeOnlineStatus: "contacts", whoCanSeeListening: "nobody" });
    assert.equal(await getListening(friend.id, dj.id), null, "listening hidden on its own");
    assert.ok(await getListening(dj.id, dj.id), "the owner still sees it");

    await setPrivacy(dj.id, { whoCanSeeOnlineStatus: "nobody", whoCanSeeListening: "everyone" });
    assert.equal(await getListening(friend.id, dj.id), null, "hidden presence hides it too");

    await setPrivacy(dj.id, { whoCanSeeOnlineStatus: "everyone", whoCanSeeListening: "everyone" });
    await prisma.user.update({ where: { id: dj.id }, data: { presenceStatus: "invisible" } });
    assert.equal(await getListening(stranger.id, dj.id), null, "invisible hides it");
    await prisma.user.update({ where: { id: dj.id }, data: { presenceStatus: "online" } });
    assert.ok(await getListening(stranger.id, dj.id));

    await unregisterSession(dj.id, sessionId);
    assert.equal(await getListening(stranger.id, dj.id), null, "offline hides it");

    await clearListening(dj.id);
    assert.equal(await redis.exists(`orrbit:listening:${dj.id}`), 0, "nothing left behind");
  } finally {
    await unregisterSession(dj.id, sessionId).catch(() => undefined);
    await redis.del(`orrbit:listening:${dj.id}`);
    await prisma.contactRelationship.deleteMany({
      where: { OR: [{ ownerId: dj.id }, { peerId: dj.id }] },
    });
    await prisma.user.deleteMany({ where: { id: { in: [dj.id, friend.id, stranger.id] } } });
  }
});
