import { isSafeExternalUrl } from "@orrbit/shared";

function resolveOpenExternal():
  | ((url: string) => Promise<{ ok: boolean }>)
  | null {
  const bridge = window.orrbit;
  if (!bridge) return null;
  if ("openExternalUrl" in bridge && typeof bridge.openExternalUrl === "function") {
    return bridge.openExternalUrl.bind(bridge);
  }
  if (bridge.shell && typeof bridge.shell.openExternalUrl === "function") {
    return bridge.shell.openExternalUrl.bind(bridge.shell);
  }
  return null;
}

export async function openExternalUrl(url: string): Promise<boolean> {
  if (!isSafeExternalUrl(url)) return false;
  const open = resolveOpenExternal();
  if (!open) {
    window.open(url, "_blank", "noopener,noreferrer");
    return true;
  }
  const result = await open(url);
  return result.ok;
}
