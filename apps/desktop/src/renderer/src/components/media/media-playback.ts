/** Ensures only one HTML media element plays at a time in the renderer. */
let active: HTMLMediaElement | null = null;

export function claimMediaPlayback(element: HTMLMediaElement): void {
  if (active && active !== element && !active.paused) {
    active.pause();
  }
  active = element;
}

export function releaseMediaPlayback(element: HTMLMediaElement): void {
  if (active === element) active = null;
}

export function pauseActiveMediaPlayback(): void {
  if (active && !active.paused) active.pause();
}
