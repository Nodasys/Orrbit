import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { MediaSessionSnapshot } from "../../../preload/bridge-types.js";
import {
  formatTrackTime,
  listeningPosition,
  listeningProgress,
  pickListening,
  sameTrack,
} from "./listening.js";

const spotify: MediaSessionSnapshot = {
  appId: "Chromium.LPPMVKZAQV4WJ77G76SRNMS3HA",
  processName: "Spotify",
  title: "Aux armes et caetera",
  artist: "Serge Gainsbourg",
  album: "Aux armes et caetera",
  status: "playing",
  isVideo: false,
  positionMs: 1000,
  durationMs: 181000,
  artwork: "data:image/jpeg;base64,/9j/4AAQ",
};
const youtube: MediaSessionSnapshot = {
  ...spotify,
  appId: "Chrome",
  processName: "chrome",
  title: "Some video",
  isVideo: true,
};
const on = { listeningShareEnabled: true, listeningIgnoreVideos: true, listeningApps: {} };

describe("pickListening", () => {
  test("nothing is shared while sharing is off", () => {
    assert.equal(pickListening([spotify], { ...on, listeningShareEnabled: false }), null);
  });

  test("shares a playing music player, without a repeated album name", () => {
    assert.deepEqual(pickListening([spotify], on), {
      appKey: "spotify",
      appName: "Spotify",
      title: "Aux armes et caetera",
      artist: "Serge Gainsbourg",
      album: "",
      durationMs: 181000,
      positionMs: 1000,
      paused: false,
      artwork: "data:image/jpeg;base64,/9j/4AAQ",
    });
  });

  test("the cover stays on this computer when covers are switched off", () => {
    assert.equal(pickListening([spotify], { ...on, listeningShareArtwork: false })?.artwork, null);
    assert.equal(pickListening([{ ...spotify, artwork: null }], on)?.artwork, null);
  });

  test("respects paused players, blocked apps, browsers and videos", () => {
    assert.equal(pickListening([{ ...spotify, status: "paused" }], on), null);
    assert.equal(pickListening([spotify], { ...on, listeningApps: { spotify: false } }), null);
    assert.equal(pickListening([{ ...youtube, isVideo: false }], on), null, "browsers need a yes");
    const browserAllowed = { ...on, listeningApps: { chrome: true } };
    assert.equal(pickListening([youtube], browserAllowed), null, "videos ignored");
    assert.equal(
      pickListening([youtube], { ...browserAllowed, listeningIgnoreVideos: false })?.appKey,
      "chrome",
    );
    assert.equal(pickListening([youtube, spotify], on)?.appKey, "spotify");
  });

  test("a shared track that gets paused stays, marked as paused", () => {
    const shared = pickListening([spotify], on);
    const paused = pickListening([{ ...spotify, status: "paused", positionMs: 4000 }], on, shared);
    assert.equal(paused?.paused, true);
    assert.equal(paused?.positionMs, 4000);
    const other = { ...spotify, title: "Another one", status: "paused" as const };
    assert.equal(pickListening([other], on, shared), null, "never a track that was not shared");
    assert.equal(
      pickListening(
        [{ ...spotify, status: "paused" }],
        { ...on, listeningShareEnabled: false },
        shared,
      ),
      null,
    );
  });
});

test("track helpers", () => {
  const a = pickListening([spotify], on);
  assert.equal(sameTrack(a, pickListening([{ ...spotify, positionMs: 5000 }], on)), true);
  assert.equal(sameTrack(a, null), false);
  const base = {
    appKey: "spotify",
    appName: "Spotify",
    title: "t",
    artist: "",
    album: "",
    durationMs: 100_000,
    startedAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    expiresAt: new Date(0).toISOString(),
    positionMs: 40_000,
    paused: false,
    artworkId: null,
    receivedAt: 50_000,
  };
  // Counted from when it arrived here, whatever the startedAt clock says.
  assert.equal(listeningProgress(base, 60_000), 0.5);
  assert.equal(listeningPosition({ ...base, paused: true }, 90_000), 40_000);
  assert.equal(listeningPosition(base, 500_000), 100_000, "never past the end");
  assert.equal(listeningProgress({ ...base, durationMs: null }), null);
  assert.equal(formatTrackTime(181_000), "3:01");
});
