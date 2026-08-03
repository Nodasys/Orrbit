import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const mode = process.argv[2];
if (mode !== "check" && mode !== "write") {
  throw new Error("Usage: node scripts/format-changed.mjs <check|write> [--since=<git-ref>]");
}

const requestedBase =
  process.argv.find((argument) => argument.startsWith("--since="))?.slice("--since=".length) ??
  process.env.ORRBIT_FORMAT_BASE ??
  "HEAD";

function gitBuffer(...args) {
  return execFileSync("git", args, { encoding: "buffer", stdio: ["ignore", "pipe", "inherit"] });
}

function validBase(candidate) {
  return (
    spawnSync("git", ["rev-parse", "--verify", `${candidate}^{commit}`], { stdio: "ignore" })
      .status === 0
  );
}

const base = validBase(requestedBase) ? requestedBase : validBase("HEAD^") ? "HEAD^" : "HEAD";
const changed = Buffer.concat([
  gitBuffer("diff", "--name-only", "-z", "--diff-filter=ACMR", base, "--"),
  gitBuffer("ls-files", "--others", "--exclude-standard", "-z"),
])
  .toString("utf8")
  .split("\0")
  .filter(Boolean);
const supported = /\.(?:[cm]?js|jsx|tsx?|jsonc?|css)$/u;
const files = [...new Set(changed.filter((file) => supported.test(file)))];

if (files.length === 0) {
  console.log("No changed source files to format.");
  process.exitCode = 0;
} else {
  const launcher = fileURLToPath(
    new URL("../node_modules/@biomejs/biome/bin/biome", import.meta.url),
  );
  const result = spawnSync(
    process.execPath,
    [
      launcher,
      "format",
      "--no-errors-on-unmatched",
      ...(mode === "write" ? ["--write"] : []),
      ...files,
    ],
    { stdio: "inherit" },
  );
  process.exitCode = result.status ?? 1;
}
