import type { FastifyInstance } from "fastify";
import { getInstanceBootstrap } from "./instance-bootstrap.service.js";

export async function instanceRoutes(app: FastifyInstance): Promise<void> {
  app.get("/instance/bootstrap", async () => ({
    bootstrap: await getInstanceBootstrap(),
  }));
}
