import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const compose = [
  "compose",
  "-p",
  "orrbit-voice-test",
  "-f",
  "deploy/test/voice/docker-compose.yml",
];
const environment = {
  ...process.env,
  NODE_ENV: "test",
  DATABASE_URL:
    "postgresql://orrbit_test:orrbit_test_password@127.0.0.1:55432/orrbit_voice_test?schema=public",
  REDIS_URL: "redis://127.0.0.1:56379",
  JWT_ACCESS_SECRET: "voice-test-access-secret",
  JWT_REFRESH_SECRET: "voice-test-refresh-secret",
  VOICE_ENABLED: "true",
  LIVEKIT_API_URL: "http://127.0.0.1:57880",
  LIVEKIT_WS_URL: "ws://127.0.0.1:57880",
  LIVEKIT_API_KEY: "LKvoiceIntegrationTest",
  LIVEKIT_API_SECRET: "voice-integration-test-secret-0123456789abcdef0123456789abcdef",
  VOICE_TOKEN_TTL_SECONDS: "300",
};

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, {
    cwd: root,
    env,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    throw new Error(
      `${command} exited with ${result.status ?? "no status"}${result.error ? `: ${result.error.message}` : ""}`,
    );
  }
}

async function waitForLiveKit() {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const response = await fetch("http://127.0.0.1:57880/", {
      signal: AbortSignal.timeout(2_000),
    }).catch(() => null);
    if (response?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("LiveKit did not become ready within 60 seconds");
}

try {
  run("docker", [...compose, "up", "-d", "--wait"]);
  await waitForLiveKit();
  run(
    process.execPath,
    [
      "node_modules/prisma/build/index.js",
      "migrate",
      "deploy",
      "--schema",
      "apps/api/prisma/schema.prisma",
    ],
    environment,
  );
  run(
    process.execPath,
    [
      "--import",
      "tsx",
      "--import",
      "./apps/api/src/tests/test-lifecycle.ts",
      "--test",
      "apps/api/src/modules/voice/voice.integration.test.ts",
      "apps/api/src/modules/voice/voice-presence.integration.test.ts",
    ],
    environment,
  );
} finally {
  run("docker", [...compose, "down", "-v", "--remove-orphans"]);
}
