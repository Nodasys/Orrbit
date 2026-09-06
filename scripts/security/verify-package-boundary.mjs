import { readdir, readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(process.argv[2] ?? "apps/desktop/release");
const forbidden = [
  "experiments/e2ee-protocol-spike",
  "experiments\\e2ee-protocol-spike",
  "@orrbit/e2ee-protocol-spike",
  "LIVEKIT_API_SECRET",
  "LIVEKIT_API_KEY",
];
const requiredMediaGuards = new Set([
  "desktopCapturer",
  "media:list-display-sources",
  "media:select-display-source",
  "media:clear-display-source",
  "setPermissionCheckHandler",
  "setPermissionRequestHandler",
  "setDisplayMediaRequestHandler",
]);

async function files(path) {
  const entries = await readdir(path, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((entry) => {
        const child = resolve(path, entry.name);
        return entry.isDirectory() ? files(child) : [child];
      }),
    )
  ).flat();
}

if (!(await stat(root).catch(() => null))?.isDirectory()) {
  throw new Error(`Packaged application directory not found: ${root}`);
}

for (const path of await files(root)) {
  const normalized = path.replaceAll("\\", "/").toLowerCase();
  if (forbidden.some((marker) => normalized.includes(marker.toLowerCase()))) {
    throw new Error(`Protocol spike path found in package: ${path}`);
  }
  if (!/\.(asar|js|cjs|mjs|json)$/i.test(path)) continue;
  const content = await readFile(path);
  if (forbidden.some((marker) => content.includes(Buffer.from(marker)))) {
    throw new Error(`Forbidden security-boundary marker found in package: ${path}`);
  }
  for (const marker of requiredMediaGuards) {
    if (content.includes(Buffer.from(marker))) requiredMediaGuards.delete(marker);
  }
}

if (requiredMediaGuards.size > 0) {
  throw new Error(
    `Packaged media permission guards are missing: ${[...requiredMediaGuards].join(", ")}`,
  );
}

console.log("Packaged security and media-permission boundaries are valid.");
