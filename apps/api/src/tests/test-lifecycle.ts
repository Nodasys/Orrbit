import { after } from "node:test";

after(async () => {
  const { closeApiDataClients } = await import("../lib/api-lifecycle.js");
  await closeApiDataClients();
});
