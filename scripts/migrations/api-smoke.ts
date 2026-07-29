import assert from "node:assert/strict";
import { buildApp } from "../../apps/api/src/app.js";
import { closeApiDataClients } from "../../apps/api/src/lib/api-lifecycle.js";

async function main(): Promise<void> {
  const app = await buildApp();
  try {
    await app.ready();
    const response = await app.inject({ method: "GET", url: "/health" });
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.json().database, "connected");
  } finally {
    await app.close();
    await closeApiDataClients();
  }
}

void main();
