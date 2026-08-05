import assert from "node:assert/strict";
import test from "node:test";
import { useReactionPickerStore } from "../store/reactionPicker.js";

test("only one reaction picker target can be active", () => {
  useReactionPickerStore.getState().close();
  useReactionPickerStore.getState().openQuick({
    kind: "dm",
    conversationId: "c1",
    messageId: "m1",
    anchor: { x: 10, y: 10, width: 24, height: 24, top: 10, right: 34, bottom: 34, left: 10 },
  });
  assert.equal(useReactionPickerStore.getState().target?.messageId, "m1");
  useReactionPickerStore.getState().openQuick({
    kind: "channel",
    conversationId: "ch1",
    messageId: "m2",
    anchor: { x: 40, y: 40, width: 24, height: 24, top: 40, right: 64, bottom: 64, left: 40 },
  });
  assert.equal(useReactionPickerStore.getState().target?.messageId, "m2");
  assert.equal(useReactionPickerStore.getState().target?.kind, "channel");
  useReactionPickerStore.getState().openFull();
  assert.equal(useReactionPickerStore.getState().target?.mode, "full");
  useReactionPickerStore.getState().close();
  assert.equal(useReactionPickerStore.getState().target, null);
});
