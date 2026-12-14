import { existsSync } from "node:fs";
import { join } from "node:path";
import { nativeImage } from "electron";

function candidates(names: string[]): string[] {
  const resourcesPath = process.resourcesPath;
  return [
    ...(resourcesPath ? names.map((name) => join(resourcesPath, name)) : []),
    ...names.map((name) => join(__dirname, "../../resources", name)),
  ];
}

/** PNG first. Electron's nativeImage often fails to decode PNG-compressed .ico files and then clears the taskbar icon. */
export function resolveWindowIconPath(): string | undefined {
  return candidates(["icon.png", "icon.ico"]).find((path) => existsSync(path));
}

export function resolveTrayIconPath(): string | undefined {
  return candidates(["tray.png", "icon.png", "icon.ico"]).find((path) => existsSync(path));
}

export function loadWindowIcon(): Electron.NativeImage | undefined {
  const path = resolveWindowIconPath();
  if (!path) return undefined;
  const icon = nativeImage.createFromPath(path);
  return icon.isEmpty() ? undefined : icon;
}
