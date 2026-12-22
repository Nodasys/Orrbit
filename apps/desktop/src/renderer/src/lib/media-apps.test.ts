import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { identifyMediaApp, isMediaAppAllowed } from "./media-apps.js";

describe("identifyMediaApp", () => {
  test("recognises players by process before their Windows id", () => {
    assert.deepEqual(identifyMediaApp("Chromium.LPPMVKZAQV4WJ77G76SRNMS3HA", "Spotify"), {
      key: "spotify",
      name: "Spotify",
      kind: "music",
    });
    assert.equal(
      identifyMediaApp("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify", "").key,
      "spotify",
    );
    assert.equal(
      identifyMediaApp("Deezer.62021768415AF_q7m17pa7q8kj0!Deezer.Music", "").key,
      "deezer",
    );
    assert.equal(identifyMediaApp("308046B0AF4A39CB", "").key, "firefox");
    assert.equal(identifyMediaApp("MSEdge", "msedge").kind, "browser");
    assert.equal(identifyMediaApp("Chrome", "chrome").key, "chrome");
  });

  test("unknown players get a stable, safe id", () => {
    const app = identifyMediaApp("Chromium.XYZ", "Strange Player");
    assert.deepEqual(app, { key: "strange-player", name: "Strange Player", kind: "other" });
    const bare = identifyMediaApp("Contoso.Player_abc!App", "");
    assert.equal(bare.key, "app-contoso");
    assert.match(bare.key, /^[a-z0-9][a-z0-9-]{0,39}$/);
  });

  test("music players are on by default, others need a yes", () => {
    const spotify = identifyMediaApp("", "Spotify");
    const chrome = identifyMediaApp("Chrome", "chrome");
    assert.equal(isMediaAppAllowed(spotify, {}), true);
    assert.equal(isMediaAppAllowed(spotify, { spotify: false }), false);
    assert.equal(isMediaAppAllowed(chrome, {}), false);
    assert.equal(isMediaAppAllowed(chrome, { chrome: true }), true);
  });
});
