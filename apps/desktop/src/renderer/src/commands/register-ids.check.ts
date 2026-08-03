/**
 * ponytail: assert-based self-check for command ID uniqueness without loading the renderer store graph.
 * Run: node --import tsx apps/desktop/src/renderer/src/commands/register-ids.check.ts
 *
 * Full registration is covered by the app boot path (CommandHost).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(dir, "register-app-commands.ts"), "utf8");
const ids = [...source.matchAll(/\bid:\s*[`'"]([^`'"]+)[`'"]/g)].map((m) => m[1]!);
// also template workspace slots
assert.ok(ids.includes("app.openCommandPalette"));
assert.ok(ids.includes("message.reply"));
assert.ok(ids.includes("developer.openDevTools"));
assert.ok(ids.includes("composer.send"));
assert.ok(ids.some((id) => id.startsWith("call.")));
const unique = new Set(ids);
assert.equal(
  unique.size,
  ids.length,
  `duplicate command ids: ${ids.filter((id, i) => ids.indexOf(id) !== i).join(", ")}`,
);
console.log(`register-ids check ok (${ids.length} id literals)`);
