import assert from "node:assert/strict";
import { test } from "node:test";
import { assertDestructiveTestDatabase } from "./destructive-test-database.js";

test("destructive integration tests require an explicitly named test database", () => {
  assert.throws(
    () =>
      assertDestructiveTestDatabase(
        "postgresql://orrbit:orrbit@localhost:5433/orrbit?schema=public",
      ),
    /Refusing destructive integration tests/,
  );
  assert.doesNotThrow(() =>
    assertDestructiveTestDatabase(
      "postgresql://orrbit:orrbit@localhost:5433/orrbit_test?schema=public",
    ),
  );
  assert.doesNotThrow(() =>
    assertDestructiveTestDatabase(
      "postgresql://orrbit:orrbit@localhost:5433/orrbit?schema=orrbit_test",
    ),
  );
});
