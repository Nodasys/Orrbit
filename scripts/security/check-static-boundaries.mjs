import { readdir, readFile } from "node:fs/promises";
import { extname, join, relative } from "node:path";

const root = process.cwd();
const rendererRoot = join(root, "apps", "desktop", "src", "renderer");
const sourceRoots = [join(root, "apps"), join(root, "packages"), join(root, "scripts")];
const sourceExtensions = new Set([".js", ".cjs", ".mjs", ".ts", ".tsx"]);
const failures = [];

async function filesUnder(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (["dist", "node_modules", "out", "release"].includes(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await filesUnder(path)));
    else if (sourceExtensions.has(extname(entry.name))) files.push(path);
  }
  return files;
}

for (const path of await filesUnder(rendererRoot)) {
  const name = relative(root, path).replaceAll("\\", "/");
  if (/\.(test|check)\.[cm]?[jt]sx?$/.test(name)) continue;
  const text = await readFile(path, "utf8");
  if (/\bprocess\.env\b/.test(text)) failures.push(`${name}: renderer process.env access`);
  if (/from\s+["'](?:node:|electron)|import\s*\(\s*["'](?:node:|electron)/.test(text)) {
    failures.push(`${name}: renderer Node/Electron import`);
  }
  if (/\brequire\s*\(/.test(text)) failures.push(`${name}: renderer require() call`);
}

for (const directory of sourceRoots) {
  for (const path of await filesUnder(directory)) {
    const name = relative(root, path).replaceAll("\\", "/");
    const text = await readFile(path, "utf8");
    if (/@ts-(?:ignore|nocheck)\b/.test(text))
      failures.push(`${name}: broad TypeScript suppression`);
    if (/biome-ignore-(?:all)\b/.test(text)) failures.push(`${name}: file-wide Biome suppression`);
  }
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exitCode = 1;
} else {
  console.log("Static trust-boundary check passed.");
}
