import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { scanSecurityClaims } from "./check-claims.mjs";

test("claim checker rejects production claims and permits explicit negation", async () => {
  const root = await mkdtemp(join(tmpdir(), "orrbit-claims-"));
  try {
    await mkdir(join(root, "docs"), { recursive: true });
    await writeFile(
      join(root, "README.md"),
      "Orrbit is end-to-end encrypted\n",
    );
    await writeFile(
      join(root, "docs", "security.md"),
      "Orrbit is not currently end-to-end encrypted.\n",
    );
    const findings = await scanSecurityClaims(root);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].path, "README.md");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
