import { access, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const renderer = join(root, "apps/desktop/out/renderer");
const updatesSection = await readFile(
  join(
    root,
    "apps/desktop/src/renderer/src/components/settings/sections/ApplicationUpdatesSection.tsx",
  ),
  "utf8",
);
const readyTranslationCall = updatesSection.match(
  /t\("updates\.app\.readyToInstall",\s*\{([\s\S]*?)\}\)/,
);
if (!readyTranslationCall || !/\bversion\s*:/.test(readyTranslationCall[1])) {
  throw new Error("The packaged update-ready translation must receive its target version.");
}
if (/updates\.app\.(?:installBehaviors|preferences|downloadPhase)/.test(updatesSection)) {
  throw new Error("Desktop update UI uses a non-canonical translation path.");
}

for (const locale of ["en", "fr"]) {
  const messages = JSON.parse(
    await readFile(join(root, `apps/desktop/src/renderer/src/i18n/locales/${locale}.json`), "utf8"),
  );
  if (!messages.updates.app.readyToInstall.includes("{{version}}")) {
    throw new Error(`${locale}: update-ready translation is missing {{version}}.`);
  }
  for (const mode of ["ask", "on_close", "on_restart", "when_idle"]) {
    const label = messages.updates.app.installBehavior[mode];
    if (typeof label !== "string" || !label.trim() || label === mode) {
      throw new Error(`${locale}: missing user-facing installation label for ${mode}.`);
    }
  }
}

const files = await readdir(renderer, { recursive: true });
const textFiles = files.filter((file) => /\.(?:html|css|js)$/.test(file));

for (const file of textFiles) {
  const content = await readFile(join(renderer, file), "utf8");
  if (/["'`]\/(?:images|icons|assets)\//.test(content)) {
    throw new Error(`Packaged renderer contains a root-relative asset: ${file}`);
  }
  if (/["'`]updates\.app\.channelHint["'`]/.test(content)) {
    throw new Error(`Packaged renderer translates the channel-hint object: ${file}`);
  }
}

await access(join(renderer, "images/logo.png"));
await access(join(renderer, "images/logo-mark.png"));
await access(join(renderer, "images/logo-mark-navy.png"));
await access(join(root, "apps/desktop/resources/icon.ico"));
await access(join(root, "apps/desktop/resources/icon.png"));
await access(join(root, "apps/desktop/resources/tray.png"));
for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
  await access(join(root, `apps/desktop/resources/icons/${size}x${size}.png`));
}

console.log("Packaged renderer assets are valid.");
