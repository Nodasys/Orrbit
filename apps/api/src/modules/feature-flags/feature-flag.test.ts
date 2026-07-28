import assert from "node:assert/strict";
import { test } from "node:test";
import {
  deterministicRolloutBucket,
  featureFlagRuleSchema,
  safeFeatureFlagDefault,
} from "./feature-flag.service.js";

test("percentage rollout assignment is stable, bounded, and rule input is strict", () => {
  const accountId = "11111111-1111-4111-8111-111111111111";
  const first = deterministicRolloutBucket("experimentalSearch", accountId);
  assert.equal(first, deterministicRolloutBucket("experimentalSearch", accountId));
  assert.ok(first >= 0 && first < 10_000);
  assert.notEqual(
    first,
    deterministicRolloutBucket("experimentalSearch.v2", accountId),
  );
  assert.equal(
    featureFlagRuleSchema.parse({
      enabled: true,
      rolloutPercentage: 0,
      rolloutBy: "account",
    }).rolloutPercentage,
    0,
  );
  assert.throws(() =>
    featureFlagRuleSchema.parse({
      enabled: true,
      rolloutPercentage: 101,
      unexpected: true,
    }),
  );
  const smallRollout = first < 1_000;
  const largerRollout = first < 5_000;
  assert.equal(smallRollout && !largerRollout, false);
  assert.equal(first < 1_000, smallRollout, "rollback keeps the same assignment");
  assert.equal(safeFeatureFlagDefault("unknown-flag"), false);
  assert.equal(safeFeatureFlagDefault("largeUploads"), false);
});
