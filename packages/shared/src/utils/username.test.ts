import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { validateUsernameFormat } from "./username.js";

describe("validateUsernameFormat", () => {
  test("accepts lowercase letters", () => {
    assert.equal(validateUsernameFormat("laxyny").valid, true);
    assert.equal(validateUsernameFormat("laxyny").canonicalUsername, "laxyny");
  });

  test("accepts digits", () => {
    assert.equal(validateUsernameFormat("kevin30").valid, true);
  });

  test("accepts a single underscore", () => {
    assert.equal(validateUsernameFormat("kevin_greg").valid, true);
  });

  test("accepts user123", () => {
    assert.equal(validateUsernameFormat("user123").valid, true);
  });

  test("rejects uppercase letters", () => {
    assert.equal(validateUsernameFormat("Laxyny").valid, false);
    assert.equal(validateUsernameFormat("Kevin").valid, false);
  });

  test("rejects accents", () => {
    assert.equal(validateUsernameFormat("kévin").valid, false);
  });

  test("rejects spaces", () => {
    assert.equal(validateUsernameFormat("kevin greg").valid, false);
  });

  test("rejects hyphens", () => {
    assert.equal(validateUsernameFormat("kevin-greg").valid, false);
  });

  test("rejects periods", () => {
    assert.equal(validateUsernameFormat("kevin.greg").valid, false);
  });

  test("rejects leading underscore", () => {
    assert.equal(validateUsernameFormat("_kevin").valid, false);
  });

  test("rejects trailing underscore", () => {
    assert.equal(validateUsernameFormat("kevin_").valid, false);
  });

  test("rejects double underscore", () => {
    assert.equal(validateUsernameFormat("kevin__greg").valid, false);
  });

  test("rejects emojis", () => {
    assert.equal(validateUsernameFormat("kev😀in").valid, false);
  });

  test("rejects fewer than 3 characters", () => {
    assert.equal(validateUsernameFormat("ab").valid, false);
    assert.equal(validateUsernameFormat("ab").reason, "USERNAME_TOO_SHORT");
  });

  test("rejects more than 20 characters", () => {
    assert.equal(validateUsernameFormat("abcdefghijklmnopqrstu").valid, false);
    assert.equal(validateUsernameFormat("abcdefghijklmnopqrstu").reason, "USERNAME_TOO_LONG");
  });

  test("rejects surrounding whitespace without trimming", () => {
    assert.equal(validateUsernameFormat(" laxyny").valid, false);
    assert.equal(validateUsernameFormat("laxyny ").valid, false);
  });

  test("rejects reserved usernames", () => {
    assert.equal(validateUsernameFormat("admin").valid, false);
    assert.equal(validateUsernameFormat("admin").reason, "USERNAME_RESERVED");
  });
});
