import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const rootPackage = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
assert.equal(
  rootPackage.workspaces.some((entry) => entry.startsWith("experiments")),
  false,
  "The spike must not be an Orrbit workspace",
);

async function sourceFiles(path) {
  const entries = await readdir(path, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const target = join(path, entry.name);
    if (entry.isDirectory()) files.push(...(await sourceFiles(target)));
    else if (/\.(?:ts|tsx|js|mjs|json)$/.test(entry.name)) files.push(target);
  }
  return files;
}

for (const scope of ["apps", "packages"]) {
  for (const file of await sourceFiles(join(root, scope))) {
    const text = await readFile(file, "utf8");
    assert.equal(
      text.includes("experiments/e2ee-protocol-spike"),
      false,
      `Production source imports spike path: ${file}`,
    );
  }
}

console.log("Spike isolation boundary passed.");
