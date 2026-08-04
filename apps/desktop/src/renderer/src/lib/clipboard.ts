/**
 * Robust helper to copy text to clipboard across Electron and browser renderers.
 * Uses navigator.clipboard with automatic DOM execCommand fallback when permissions are denied.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;

  // Tier 1: Async Clipboard API
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to fallback on permission error or focus loss
    }
  }

  // Tier 2: document.execCommand('copy') fallback
  if (typeof document !== "undefined") {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.top = "-9999px";
      textarea.style.left = "-9999px";
      textarea.style.opacity = "0";
      textarea.setAttribute("readonly", "");
      document.body.appendChild(textarea);
      textarea.select();
      textarea.setSelectionRange(0, textarea.value.length);
      const success = document.execCommand("copy");
      document.body.removeChild(textarea);
      if (success) return true;
    } catch {
      // Fallback failed
    }
  }

  return false;
}
