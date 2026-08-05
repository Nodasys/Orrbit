import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "./api.js";
import {
  getUserFacingErrorMessage,
  looksLikeTechnicalErrorText,
  normalizeError,
} from "./user-facing-error.js";

await import("./i18n.js").then((module) => module.default.changeLanguage("en"));

test("network failures never surface Failed to fetch", () => {
  const message = getUserFacingErrorMessage(new TypeError("Failed to fetch"), "connection");
  assert.equal(message, "Orrbit cannot reach the server right now.");
  assert.equal(looksLikeTechnicalErrorText(message), false);
});

test("HTTP status codes map to normal language", () => {
  assert.match(
    getUserFacingErrorMessage(new ApiError(401, "UNAUTHORIZED", "Unauthorized"), "generic"),
    /session has expired/i,
  );
  assert.match(
    getUserFacingErrorMessage(new ApiError(403, "FORBIDDEN", "Forbidden"), "generic"),
    /do not have permission/i,
  );
  assert.match(
    getUserFacingErrorMessage(new ApiError(404, "NOT_FOUND", "Not Found"), "conversation"),
    /conversation is no longer available/i,
  );
  assert.match(
    getUserFacingErrorMessage(new ApiError(404, "NOT_FOUND", "Not Found"), "workspace"),
    /workspace could not be found/i,
  );
  assert.match(
    getUserFacingErrorMessage(new ApiError(410, "GONE", "Gone"), "invitation"),
    /invitation has expired/i,
  );
  assert.match(
    getUserFacingErrorMessage(new ApiError(429, "RATE_LIMITED", "Too Many Requests"), "generic"),
    /too quickly/i,
  );
  assert.match(
    getUserFacingErrorMessage(new ApiError(500, "INTERNAL", "Internal Server Error"), "generic"),
    /having trouble completing this action/i,
  );
});

test("normalized errors keep technical codes off the user message", () => {
  const normalized = normalizeError(new ApiError(500, "INTERNAL", "boom"), "settings");
  assert.equal(normalized.technicalCode, "INTERNAL");
  assert.equal(looksLikeTechnicalErrorText(normalized.message), false);
  assert.ok(normalized.supportReference?.startsWith("ORR-"));
});

test("looksLikeTechnicalErrorText catches raw production strings", () => {
  assert.equal(looksLikeTechnicalErrorText("Failed to fetch"), true);
  assert.equal(looksLikeTechnicalErrorText("404 Not Found"), true);
  assert.equal(looksLikeTechnicalErrorText("Request failed"), true);
  assert.equal(looksLikeTechnicalErrorText("Orrbit cannot reach the server right now."), false);
});
