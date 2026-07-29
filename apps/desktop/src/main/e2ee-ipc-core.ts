export function isTrustedE2eeIpcContext(input: {
  senderWindowId: number | null;
  expectedWindowId: number | null;
  senderUrl: string;
  expectedUrl: string;
  isMainFrame: boolean;
}): boolean {
  if (
    input.senderWindowId == null ||
    input.senderWindowId !== input.expectedWindowId ||
    !input.isMainFrame
  ) {
    return false;
  }
  try {
    const sender = new URL(input.senderUrl);
    const expected = new URL(input.expectedUrl);
    if (sender.protocol !== expected.protocol) return false;
    if (sender.protocol === "file:") return sender.href === expected.href;
    return (
      ["http:", "https:"].includes(sender.protocol) &&
      sender.origin === expected.origin
    );
  } catch {
    return false;
  }
}
