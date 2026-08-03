import type { FastifyInstance } from "fastify";
import { clientDescriptorFromHeaders } from "../compatibility/compatibility.service.js";
import { getInstanceBootstrap } from "./instance-bootstrap.service.js";

export async function instanceRoutes(app: FastifyInstance): Promise<void> {
  app.get("/instance/bootstrap", async (request) => ({
    bootstrap: await getInstanceBootstrap(clientDescriptorFromHeaders(request.headers)),
  }));
}
