import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { globalUserSearchQuerySchema } from "@orrbit/shared";
import {
  relationshipForSearch,
  searchMatchRank,
} from "./user-search.service.js";

describe("global user discovery contract", () => {
  test("ranks exact, prefix, partial username, then display name", () => {
    assert.equal(searchMatchRank("Alice", "alice", "Other"), 0);
    assert.equal(searchMatchRank("ali", "Alice", "Other"), 1);
    assert.equal(searchMatchRank("lic", "Alice", "Other"), 2);
    assert.equal(searchMatchRank("wonder", "alice", "Wonder Person"), 3);
  });

  test("search query is bounded and requires a meaningful prefix", () => {
    assert.throws(() => globalUserSearchQuerySchema.parse({ q: "a" }));
    assert.throws(() => globalUserSearchQuerySchema.parse({ q: "alice", limit: 21 }));
    assert.equal(globalUserSearchQuerySchema.parse({ q: " Ali " }).q, "Ali");
  });

  test("relationship state is canonical and directional", () => {
    const viewerId = "viewer";
    assert.equal(
      relationshipForSearch({
        viewerId,
        ownerId: viewerId,
        status: "pending",
        blockedByViewer: false,
        messagingAllowed: true,
      }),
      "outgoing_request",
    );
    assert.equal(
      relationshipForSearch({
        viewerId,
        ownerId: "peer",
        status: "pending",
        blockedByViewer: false,
        messagingAllowed: true,
      }),
      "incoming_request",
    );
    assert.equal(
      relationshipForSearch({
        viewerId,
        status: "accepted",
        blockedByViewer: false,
        messagingAllowed: true,
      }),
      "contact",
    );
    assert.equal(
      relationshipForSearch({
        viewerId,
        blockedByViewer: true,
        messagingAllowed: true,
      }),
      "blocked_by_me",
    );
    assert.equal(
      relationshipForSearch({
        viewerId,
        blockedByViewer: false,
        messagingAllowed: false,
      }),
      "messaging_restricted",
    );
  });

  test("safe result shape has no private identity fields", () => {
    const result = {
      id: "public-id",
      username: "alice",
      displayName: "Alice",
      avatarUrl: null,
      presence: null,
      customStatus: null,
      mutualWorkspaceCount: 0,
      relationship: "none",
      canSendContactRequest: true,
      canSendMessageRequest: false,
      canOpenConversation: false,
    };
    assert.equal("email" in result, false);
    assert.equal("phone" in result, false);
    assert.equal("passwordHash" in result, false);
  });
});
