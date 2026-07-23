import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { audienceAllowsContext, parseDmPrivacy } from "./privacy.resolver.js";

describe("dm privacy resolver", () => {
  test("global discovery uses privacy-conscious defaults", () => {
    const privacy = parseDmPrivacy({ privacy: {} });
    assert.equal(privacy.whoCanFindByUsername, "everyone");
    assert.equal(privacy.whoCanFindByDisplayName, "shared_workspace");
    assert.equal(privacy.whoCanSendContactRequest, "everyone");
  });

  test("legacy search visibility remains enforced", () => {
    const privacy = parseDmPrivacy({ privacy: { searchVisibility: "nobody" } });
    assert.equal(privacy.whoCanFindByUsername, "nobody");
    assert.equal(privacy.whoCanFindByDisplayName, "nobody");
  });

  test("audiences resolve from already-loaded relationship context", () => {
    assert.equal(
      audienceAllowsContext("shared_workspace", {
        isContact: false,
        sharesWorkspace: true,
      }),
      true,
    );
    assert.equal(
      audienceAllowsContext("contacts", {
        isContact: false,
        sharesWorkspace: true,
      }),
      false,
    );
    assert.equal(
      audienceAllowsContext("contacts", {
        isContact: true,
        sharesWorkspace: false,
      }),
      true,
    );
    assert.equal(
      audienceAllowsContext("nobody", {
        isContact: true,
        sharesWorkspace: true,
      }),
      false,
    );
  });

  test("maps legacy allowDirectMessages false to nobody", () => {
    const privacy = parseDmPrivacy({
      privacy: { allowDirectMessages: false },
    });
    assert.equal(privacy.whoCanMessageRequest, "nobody");
  });

  test("maps legacy allowDirectMessages true to shared_workspace", () => {
    const privacy = parseDmPrivacy({
      privacy: { allowDirectMessages: true },
    });
    assert.equal(privacy.whoCanMessageRequest, "shared_workspace");
  });

  test("respects explicit whoCanMessageRequest", () => {
    const privacy = parseDmPrivacy({
      privacy: { whoCanMessageRequest: "contacts" },
    });
    assert.equal(privacy.whoCanMessageRequest, "contacts");
  });

  test("defaults whoCanSeeEmail to nobody", () => {
    assert.equal(parseDmPrivacy({ privacy: {} }).whoCanSeeEmail, "nobody");
  });

  test("respects explicit whoCanSeeEmail", () => {
    assert.equal(
      parseDmPrivacy({ privacy: { whoCanSeeEmail: "shared_workspace" } }).whoCanSeeEmail,
      "shared_workspace",
    );
  });

  test("defaults whoCanSeeJoinedAt to shared_workspace", () => {
    assert.equal(parseDmPrivacy({ privacy: {} }).whoCanSeeJoinedAt, "shared_workspace");
  });

  test("respects explicit whoCanSeeJoinedAt", () => {
    assert.equal(
      parseDmPrivacy({ privacy: { whoCanSeeJoinedAt: "nobody" } }).whoCanSeeJoinedAt,
      "nobody",
    );
  });

  test("read receipts default true and respect sendReadReceipts", () => {
    assert.equal(parseDmPrivacy({ privacy: {} }).sendReadReceipts, true);
    assert.equal(
      parseDmPrivacy({ privacy: { sendReadReceipts: false } }).sendReadReceipts,
      false,
    );
    assert.equal(
      parseDmPrivacy({ privacy: { readReceipts: false } }).sendReadReceipts,
      false,
    );
  });

  test("typing indicators respect legacy and new keys", () => {
    assert.equal(parseDmPrivacy({ privacy: {} }).sendTypingIndicators, true);
    assert.equal(
      parseDmPrivacy({ privacy: { typingIndicators: false } }).sendTypingIndicators,
      false,
    );
  });
});
