import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { MockOnlyTransport } from "./mock-transport.mjs";

test("spike transport cannot target production endpoints", () => {
  assert.throws(() => new MockOnlyTransport("https://api.orrbit.example"));
  assert.throws(() => new MockOnlyTransport("http://127.0.0.1:4000"));
  const transport = new MockOnlyTransport();
  transport.send({ id: "test-envelope", opaque: true });
  assert.deepEqual(transport.receive(), {
    id: "test-envelope",
    opaque: true,
  });
});

test("candidate results cannot report protocol success without a dependency", async () => {
  const results = JSON.parse(
    await readFile(new URL("./candidate-results.json", import.meta.url), "utf8"),
  );
  assert.equal(results.selectedCandidate, null);
  assert.equal(results.productionDatabaseAccess, false);
  assert.equal(results.productionEndpointAccess, false);
  assert.ok(
    results.candidates.every(
      (candidate) =>
        candidate.dependencyInstalled === false &&
        candidate.status.startsWith("BLOCKED_"),
    ),
  );
  assert.ok(
    Object.values(results.technicalCases).every(
      (status) => status === "BLOCKED_NOT_RUN",
    ),
  );
});
