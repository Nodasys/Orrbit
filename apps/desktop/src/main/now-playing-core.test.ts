import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseMediaSessions } from "./now-playing-core.js";

describe("parseMediaSessions", () => {
  test("reads what the watcher prints", () => {
    const line = JSON.stringify([
      {
        app: "Chromium.LPPMVKZAQV4WJ77G76SRNMS3HA",
        proc: "Spotify",
        title: "Aux armes et caetera",
        artist: "Serge Gainsbourg",
        album: "Aux armes et caetera",
        status: 4,
        type: 0,
        pos: 109162,
        end: 181448,
      },
    ]);
    assert.deepEqual(parseMediaSessions(line), [
      {
        appId: "Chromium.LPPMVKZAQV4WJ77G76SRNMS3HA",
        processName: "Spotify",
        title: "Aux armes et caetera",
        artist: "Serge Gainsbourg",
        album: "Aux armes et caetera",
        status: "playing",
        isVideo: false,
        durationMs: 181448,
        positionMs: 109162,
      },
    ]);
  });

  test("accepts a single unwrapped session and empty lists", () => {
    const single = parseMediaSessions(
      JSON.stringify({ app: "Spotify.exe", title: "Song", status: 5, type: 2, pos: 0, end: 0 }),
    );
    assert.equal(single?.length, 1);
    assert.equal(single?.[0]?.status, "paused");
    assert.equal(single?.[0]?.isVideo, true);
    assert.equal(single?.[0]?.durationMs, null);
    assert.deepEqual(parseMediaSessions("[]"), []);
  });

  test("drops junk, untitled sessions and impossible timings", () => {
    assert.equal(parseMediaSessions("not json"), null);
    assert.equal(parseMediaSessions("42"), null);
    const sessions = parseMediaSessions(
      JSON.stringify([
        { app: "x", title: "" },
        { app: "", title: "No app" },
        { app: "vlc", title: "Line\nbreak", pos: 5000, end: 1000 },
      ]),
    );
    assert.equal(sessions?.length, 1);
    assert.equal(sessions?.[0]?.title, "Line break");
    assert.equal(sessions?.[0]?.positionMs, null);
  });
});
