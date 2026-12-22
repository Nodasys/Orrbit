/** Whether the person is at their computer, as last told by the desktop app. */
export type ActivityLevel = "active" | "idle";

let current: ActivityLevel = "active";

export function getActivityLevel(): ActivityLevel {
  return current;
}

export function setActivityLevel(level: ActivityLevel): void {
  current = level;
}
