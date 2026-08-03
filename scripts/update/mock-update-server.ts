#!/usr/bin/env node
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../..");
const port = Number(process.env.MOCK_UPDATE_PORT ?? 4099);

async function main(): Promise<void> {
  const manifestPath = join(repoRoot, "updates", "sample", "manifest.json");
  const packagesDir = join(repoRoot, "updates", "packages");

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);

    if (url.pathname === "/manifest.json") {
      const body = await readFile(manifestPath, "utf8");
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(body);
      return;
    }

    if (url.pathname.startsWith("/packages/")) {
      const fileName = url.pathname.replace("/packages/", "");
      const filePath = join(packagesDir, fileName);
      try {
        const fileStat = await stat(filePath);
        response.writeHead(200, {
          "Content-Type": "application/gzip",
          "Content-Length": fileStat.size,
        });
        createReadStream(filePath).pipe(response);
      } catch {
        response.writeHead(404, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: "Package not found" }));
      }
      return;
    }

    response.writeHead(404, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ error: "Not found" }));
  });

  server.listen(port, "127.0.0.1", () => {
    console.log(`Mock update server listening on http://127.0.0.1:${port}`);
    console.log(`Manifest: http://127.0.0.1:${port}/manifest.json`);
    console.log(`Package:  http://127.0.0.1:${port}/packages/orrbit-0.1.1.tar.gz`);
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
