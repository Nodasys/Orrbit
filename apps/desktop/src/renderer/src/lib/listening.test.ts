import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { MediaSessionSnapshot } from "../../../preload/bridge-types.js";
import { formatTrackTime, listeningProgress, pickListening, sameTrack } from "./listening.js";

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
    });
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
});

test("track helpers", () => {
  const a = pickListening([spotify], on);
  assert.equal(sameTrack(a, pickListening([{ ...spotify, positionMs: 5000 }], on)), true);
  assert.equal(sameTrack(a, null), false);
  assert.equal(listeningProgress(new Date(10_000).toISOString(), 100_000, 60_000), 0.5);
  assert.equal(listeningProgress(null, 100_000), null);
  assert.equal(formatTrackTime(181_000), "3:01");
});
