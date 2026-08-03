import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("deployment releases Caddy UDP 443 before starting LiveKit", async () => {
  const activation = await readFile("deploy/vps/activate-release.sh", "utf8");
  const compose = await readFile("deploy/vps/docker-compose.yml", "utf8");
  const deploy = await readFile("deploy/vps/deploy.ps1", "utf8");
  const attributes = await readFile(".gitattributes", "utf8");
  const releaseUdp = activation.indexOf("up -d --no-deps caddy");
  const startLiveKit = activation.indexOf("up -d livekit");
  assert.ok(releaseUdp >= 0 && releaseUdp < startLiveKit);
  assert.equal(compose.includes('"443:443/udp"'), false);
  assert.match(deploy, /git -C \$repo archive/);
  assert.doesNotMatch(deploy, /git -C \$repo ls-files/);
  assert.match(attributes, /^\*\.sh text eol=lf$/m);
});
