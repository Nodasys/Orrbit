import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canAdvanceTo, previousWizardState, stateIndex, wizardMeta } from "./installation-state.js";

describe("installation state flow", () => {
  it("places a failed apply at the review position, past every wizard step", () => {
    assert.equal(stateIndex("failed"), stateIndex("review"));
    assert.ok(stateIndex("failed") > stateIndex("instance_configuration"));
    assert.ok(stateIndex("failed") > stateIndex("administrator_creation"));
  });

  it("keeps a failed apply on the review step so the failure stays visible", () => {
    assert.equal(wizardMeta("failed", []).currentStep, "review");
    assert.equal(previousWizardState("failed"), "backup_configuration");
    assert.equal(canAdvanceTo("failed", "review"), true);
    assert.equal(canAdvanceTo("failed", "completed"), false);
  });
});
