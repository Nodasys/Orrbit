import type { FastifyInstance } from "fastify";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as attachmentService from "./attachment.service.js";

export async function attachmentRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/attachments/:attachmentId", async (request, reply) => {
    const { attachmentId } = request.params as { attachmentId: string };
    const file = await attachmentService.getAttachmentForDownload(
      requireUser(request).id,
      attachmentId,
    );
    return reply
      .header("Content-Type", file.mimeType)
      .header("Content-Disposition", `inline; filename="${file.originalName}"`)
      .send(file.data);
  });
}
