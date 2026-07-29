import { readdir, readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(process.argv[2] ?? "apps/desktop/release");
const forbidden = [
  "experiments/e2ee-protocol-spike",
  "experiments\\e2ee-protocol-spike",
  "@orrbit/e2ee-protocol-spike",
];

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
  if (
    forbidden.some((marker) =>
      content.includes(Buffer.from(marker)),
    )
  ) {
    throw new Error(`Protocol spike marker found in package: ${path}`);
  }
}

console.log("Packaged application contains no E2EE protocol-spike marker.");
