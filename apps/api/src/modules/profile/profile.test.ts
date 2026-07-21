import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  decodeProfileBanner,
  encodeProfileBanner,
  PROFILE_BADGES,
  PROFILE_BADGE_IDS,
} from "@orrbit/shared";
import { parseDmPrivacy } from "../dm/privacy.resolver.js";

describe("profile banner encoding", () => {
  test("round-trips color and gradient", () => {
    assert.equal(
      encodeProfileBanner({ kind: "color", value: "#112233" }),
      "orrbit:color:#112233",
    );
    assert.deepEqual(decodeProfileBanner("orrbit:color:#112233"), {
      kind: "color",
      value: "#112233",
    });
    assert.deepEqual(decodeProfileBanner("orrbit:gradient:ocean"), {
      kind: "gradient",
      value: "ocean",
    });
    assert.deepEqual(decodeProfileBanner("https://cdn.example/banner.png"), {
      kind: "image",
      value: "https://cdn.example/banner.png",
    });
    assert.deepEqual(decodeProfileBanner(null), { kind: "none", value: null });
  });
});

describe("email privacy defaults", () => {
  test("email is nobody by default", () => {
    const privacy = parseDmPrivacy({});
    assert.equal(privacy.whoCanSeeEmail, "nobody");
    assert.equal(privacy.whoCanSeeBiography, "shared_workspace");
    assert.equal(privacy.whoCanSeeLinks, "shared_workspace");
  });

  test("explicit shared_workspace email is preserved", () => {
    const privacy = parseDmPrivacy({
      privacy: { whoCanSeeEmail: "shared_workspace" },
    });
    assert.equal(privacy.whoCanSeeEmail, "shared_workspace");
  });
});

describe("profile badges", () => {
  test("badge ids are stable and labeled", () => {
    for (const id of PROFILE_BADGE_IDS) {
      assert.ok(PROFILE_BADGES[id].labelKey.startsWith("profile.badges."));
      assert.equal(PROFILE_BADGES[id].id, id);
    }
  });
});
