import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import { getOrFetchLinkPreview } from "./link-preview.service.js";

const linkPreviewBodySchema = z.object({
  url: z.string().url().max(2000),
});

export async function linkRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.post("/links/preview", async (request) => {
    const { id } = requireUser(request);
    const { url } = linkPreviewBodySchema.parse(request.body);
    return getOrFetchLinkPreview(id, url);
  });
}
