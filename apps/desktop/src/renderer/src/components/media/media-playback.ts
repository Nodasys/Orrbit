/** Ensures only one HTML media element plays at a time in the renderer. */
let active: HTMLMediaElement | null = null;
const registered = new Set<HTMLMediaElement>();

export function registerMediaElement(element: HTMLMediaElement): () => void {
  registered.add(element);
  return () => {
    registered.delete(element);
    releaseMediaPlayback(element);
  };
}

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

/** Pause every registered media element (window hidden / unfocused). */
export function pauseAllMediaPlayback(): void {
  for (const element of registered) {
    if (!element.paused) element.pause();
  }
  pauseActiveMediaPlayback();
}

export function getRegisteredMediaElementCount(): number {
  return registered.size;
}
