import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { app, nativeImage } from "electron";

function candidates(names: string[]): string[] {
  const resourcesPath = process.resourcesPath;
  return [
    ...(resourcesPath ? names.map((name) => join(resourcesPath, name)) : []),
    ...names.map((name) => join(__dirname, "../../resources", name)),
  ];
}

/** The .ico carries a drawing per size, which Windows needs for a sharp taskbar icon. */
const WINDOW_ICON_NAMES =
  process.platform === "win32" ? ["icon.ico", "icon.png"] : ["icon.png", "icon.ico"];

/**
 * A copy of the icon outside the install folder. An update removes that folder for a moment; if
 * Explorer looks for the icon right then, it caches a blank page and keeps showing it.
 * The content hash in the name makes a new logo a new path, so it is not served from that cache.
 */
export function resolveShellIconPath(): string | undefined {
  const source = candidates(["icon.ico"]).find((path) => existsSync(path));
  if (!source || !app.isPackaged) return source;
  try {
    const content = readFileSync(source);
    const hash = createHash("sha256").update(content).digest("hex").slice(0, 10);
    const directory = app.getPath("userData");
    const name = `app-icon-${hash}.ico`;
    const target = join(directory, name);
    if (existsSync(target)) return target;
    mkdirSync(directory, { recursive: true });
    writeFileSync(target, content);
    for (const file of readdirSync(directory)) {
      if (/^app-icon-[0-9a-f]+\.ico$/.test(file) && file !== name)
        unlinkSync(join(directory, file));
    }
    return target;
  } catch {
    return source;
  }
}

export function resolveTrayIconPath(): string | undefined {
  return candidates(["tray.png", "icon.png", "icon.ico"]).find((path) => existsSync(path));
}

export function loadWindowIcon(): Electron.NativeImage | undefined {
  for (const path of candidates(WINDOW_ICON_NAMES)) {
    if (!existsSync(path)) continue;
    const icon = nativeImage.createFromPath(path);
    if (!icon.isEmpty()) return icon;
  }
  return undefined;
}
