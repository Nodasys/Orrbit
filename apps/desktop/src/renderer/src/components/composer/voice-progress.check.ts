import { voiceProgress } from "./voice-progress.js";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

assert(voiceProgress(0, 5) === 0, "start");
assert(voiceProgress(2.5, 5) === 0.5, "mid");
assert(voiceProgress(5, 5) === 1, "end");
assert(voiceProgress(9, 5) === 1, "clamp high");
assert(voiceProgress(-1, 5) === 0, "clamp low");
assert(voiceProgress(1, 0) === 0, "no duration");
assert(voiceProgress(Number.NaN, 5) === 0, "nan current");

console.log("voice-progress.check: ok");
