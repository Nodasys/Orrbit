const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function focusableElements(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (element) => !element.hidden && element.getAttribute("aria-hidden") !== "true",
  );
}

export function trapTabKey(
  container: HTMLElement,
  event: { key: string; shiftKey: boolean; preventDefault: () => void },
): void {
  if (event.key !== "Tab") return;
  const elements = focusableElements(container);
  if (elements.length === 0) {
    event.preventDefault();
    container.focus();
    return;
  }
  const first = elements[0]!;
  const last = elements.at(-1)!;
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

export function nextListIndex(
  current: number,
  length: number,
  key: "ArrowDown" | "ArrowUp" | "Home" | "End",
): number {
  if (length <= 0) return 0;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  if (key === "ArrowDown") return (current + 1) % length;
  return (current - 1 + length) % length;
}

export function moveMessageFocus(
  current: HTMLElement,
  key: string,
): boolean {
  if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(key)) return false;
  const scope = current.parentElement;
  if (!scope) return false;
  const messages = [...scope.querySelectorAll<HTMLElement>("[data-message-id]")];
  const index = messages.indexOf(current);
  if (index < 0) return false;
  const mapped = key as "ArrowUp" | "ArrowDown" | "Home" | "End";
  messages[nextListIndex(index, messages.length, mapped)]?.focus();
  return true;
}
