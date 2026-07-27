import type { AppActivityState, ResourcePolicy } from "../preload/bridge-types.js";

export interface ResourcePolicyInput {
  activity: AppActivityState;
  onBattery: boolean;
  energySaver: boolean;
  screenLocked: boolean;
  limitedNetwork: boolean;
  offline: boolean;
  safeMode: boolean;
  adaptive: boolean;
  reduceData: boolean;
  pauseBackgroundAnimation: boolean;
  reduceAnimationOnBattery: boolean;
}

export function deriveResourcePolicy(input: ResourcePolicyInput): ResourcePolicy {
  const background =
    input.activity === "hidden" ||
    input.activity === "minimized" ||
    input.activity === "system-suspended" ||
    input.screenLocked;
  const batterySaving =
    input.adaptive && input.onBattery && (input.energySaver || input.reduceAnimationOnBattery);
  const limited = input.reduceData && input.limitedNetwork;
  const restricted = input.safeMode || input.offline || limited || batterySaving;
  const reasonCodes = [
    background ? "background" : null,
    input.onBattery ? "battery" : null,
    input.energySaver ? "energy-saver" : null,
    limited ? "limited-network" : null,
    input.offline ? "offline" : null,
    input.safeMode ? "safe-mode" : null,
    input.screenLocked ? "screen-locked" : null,
  ].filter((value): value is string => Boolean(value));

  return {
    activity: input.activity,
    onBattery: input.onBattery,
    energySaver: input.energySaver,
    screenLocked: input.screenLocked,
    limitedNetwork: limited,
    offline: input.offline,
    safeMode: input.safeMode,
    allowAnimations:
      !input.safeMode &&
      !(background && input.pauseBackgroundAnimation) &&
      !batterySaving,
    allowMediaPreload: !background && !restricted,
    allowAutomaticDownloads: !background && !restricted,
    allowBackgroundPreviews: !background && !restricted,
    allowUpdateDownload: !input.offline && !limited && !batterySaving && !input.safeMode,
    essentialMessaging: true,
    reasonCodes,
  };
}
