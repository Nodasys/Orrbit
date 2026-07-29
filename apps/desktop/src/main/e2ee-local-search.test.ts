import assert from "node:assert/strict";
import test from "node:test";
import {
  e2eeLocalSearchMigration,
  e2eeLocalSearchPartition,
} from "./e2ee-local-search.js";

test("local search partitions accounts and rebuilds unknown schemas", () => {
  assert.notEqual(
    e2eeLocalSearchPartition("account-a", "device-a"),
    e2eeLocalSearchPartition("account-b", "device-a"),
  );
  assert.equal(e2eeLocalSearchMigration(null), "initialize");
  assert.equal(e2eeLocalSearchMigration(1), "reuse");
  assert.equal(e2eeLocalSearchMigration(2), "drop_and_rebuild");
});
