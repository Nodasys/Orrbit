import { access, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const renderer = join(root, "apps/desktop/out/renderer");
const files = await readdir(renderer, { recursive: true });
const textFiles = files.filter((file) => /\.(?:html|css|js)$/.test(file));

for (const file of textFiles) {
  const content = await readFile(join(renderer, file), "utf8");
  if (/(?:src|href)=["']\/(?:images|icons|assets)\//.test(content)) {
    throw new Error(`Packaged renderer contains a root-relative asset: ${file}`);
  }
}

await access(join(renderer, "images/logo.png"));
await access(join(root, "apps/desktop/resources/icon.ico"));
await access(join(root, "apps/desktop/resources/icon.png"));

console.log("Packaged renderer assets are valid.");
