import type { FastifyInstance } from "fastify";
import { getInstanceBootstrap } from "./instance-bootstrap.service.js";
import { clientDescriptorFromHeaders } from "../compatibility/compatibility.service.js";

export async function instanceRoutes(app: FastifyInstance): Promise<void> {
  app.get("/instance/bootstrap", async (request) => ({
    bootstrap: await getInstanceBootstrap(clientDescriptorFromHeaders(request.headers)),
  }));
}
