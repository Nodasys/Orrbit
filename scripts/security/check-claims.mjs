import { readFile, readdir } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const registry = JSON.parse(
  await readFile(join(scriptDir, "security-claims-allowlist.json"), "utf8"),
);
const forbidden = [
  /\bOrrbit is end-to-end encrypted\b/i,
  /\bOnly you can read your messages\b/i,
  /\bThe server cannot read your messages\b/i,
  /\bAll files are encrypted before storage\b/i,
  /\bZero[- ]knowledge\b/i,
  /\bFully encrypted\b/i,
];
const allowed = registry.allowedLinePatterns.map(
  (pattern) => new RegExp(pattern, "i"),
);
const extensions = /\.(?:md|json|ts|tsx)$/i;

async function filesUnder(path) {
  const entries = await readdir(path, { withFileTypes: true }).catch(() => []);
  const files = [];
  for (const entry of entries) {
    const target = join(path, entry.name);
    if (entry.isDirectory()) {
      if (!["node_modules", "dist", "out", "release"].includes(entry.name)) {
        files.push(...(await filesUnder(target)));
      }
    } else if (
      extensions.test(entry.name) &&
      !/\.(?:test|spec)\.[^.]+$/i.test(entry.name)
    ) {
      files.push(target);
    }
  }
  return files;
}

export async function scanSecurityClaims(root) {
  const paths = [
    join(root, "docs"),
    join(root, "apps", "api", "src"),
    join(root, "apps", "desktop", "src"),
    join(root, "packages", "shared", "src"),
    join(root, "README.md"),
  ];
  const files = [];
  for (const path of paths) {
    if (extensions.test(path)) files.push(path);
    else files.push(...(await filesUnder(path)));
  }
  const findings = [];
  for (const file of files) {
    const text = await readFile(file, "utf8").catch(() => "");
    for (const [index, line] of text.split(/\r?\n/).entries()) {
      const phrase = forbidden.find((pattern) => pattern.test(line));
      if (!phrase || allowed.some((pattern) => pattern.test(line))) continue;
      findings.push({
        path: relative(root, file).replaceAll("\\", "/"),
        line: index + 1,
        text: line.trim(),
      });
    }
  }
  return findings;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(
    process.argv[process.argv.indexOf("--root") + 1] ?? join(scriptDir, "..", ".."),
  );
  const findings = await scanSecurityClaims(root);
  if (findings.length) {
    for (const item of findings) {
      console.error(`${item.path}:${item.line}: unsupported security claim: ${item.text}`);
    }
    process.exitCode = 1;
  } else {
    console.log("Security claim check passed.");
  }
}
