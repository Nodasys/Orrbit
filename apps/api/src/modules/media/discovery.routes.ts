import type { FastifyInstance } from "fastify";
import {
  attachmentSearchQuerySchema,
  conversationContentQuerySchema,
  createBulkDownloadSchema,
  dataSaverPreferencesSchema,
  documentSearchQuerySchema,
} from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import { enforceRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { getDocumentCapabilities } from "./discovery-capabilities.service.js";
import {
  getAttachmentRichMeta,
  getAttachmentTextExcerpt,
  listConversationContent,
} from "./conversation-browse.service.js";
import { searchAttachments, searchInsideDocument } from "./document-search.service.js";
import {
  cancelBulkDownloadJob,
  createBulkDownloadJob,
  getBulkDownloadJob,
  streamBulkArchive,
} from "./bulk-download.service.js";
import { getDataSaverPreferences, updateDataSaverPreferences } from "./data-saver.service.js";
import { enqueueDocumentEnrichment } from "./document-extract.service.js";
import { prisma } from "../../lib/prisma.js";
import { BadRequestError, ForbiddenError } from "../../lib/errors.js";
import { env } from "../../config/env.js";

export async function discoveryRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/media/document-capabilities", async () => {
    return { capabilities: getDocumentCapabilities() };
  });

  app.get("/media/data-saver", async (request) => {
    const prefs = await getDataSaverPreferences(requireUser(request).id);
    return { preferences: prefs };
  });

  app.put("/media/data-saver", async (request) => {
    const body = dataSaverPreferencesSchema.parse(request.body ?? {});
    const preferences = await updateDataSaverPreferences(requireUser(request).id, body);
    return { preferences };
  });

  app.get("/media/attachments/:attachmentId/meta", async (request) => {
    const { attachmentId } = request.params as { attachmentId: string };
    return getAttachmentRichMeta(requireUser(request).id, attachmentId);
  });

  app.get("/media/attachments/:attachmentId/excerpt", async (request) => {
    const { attachmentId } = request.params as { attachmentId: string };
    return getAttachmentTextExcerpt(requireUser(request).id, attachmentId);
  });

  app.get("/media/attachments/:attachmentId/search", async (request) => {
    await enforceRateLimit(rateLimitKey("doc-search", requireUser(request).id), 60, 60);
    const { attachmentId } = request.params as { attachmentId: string };
    const query = documentSearchQuerySchema.parse(request.query ?? {});
    return searchInsideDocument(requireUser(request).id, attachmentId, query);
  });

  app.post("/media/attachments/:attachmentId/reprocess-document", async (request) => {
    const userId = requireUser(request).id;
    const { attachmentId } = request.params as { attachmentId: string };
    const att = await prisma.mediaAttachment.findFirst({
      where: { id: attachmentId, uploaderId: userId, deletedAt: null },
    });
    if (!att) throw new ForbiddenError("Only the uploader can reprocess");
    await enqueueDocumentEnrichment(attachmentId);
    return { ok: true };
  });

  app.get("/media/search", async (request) => {
    await enforceRateLimit(rateLimitKey("att-search", requireUser(request).id), 60, 60);
    if (!env.DOCUMENT_SEARCH_ENABLED) throw new BadRequestError("Document search disabled");
    const query = attachmentSearchQuerySchema.parse(request.query ?? {});
    return searchAttachments(requireUser(request).id, query);
  });

  app.get("/dm/conversations/:conversationId/content", async (request) => {
    const { conversationId } = request.params as { conversationId: string };
    const query = conversationContentQuerySchema.parse(request.query ?? {});
    return listConversationContent(
      requireUser(request).id,
      { dmConversationId: conversationId },
      query,
    );
  });

  app.get("/channels/:channelId/content", async (request) => {
    const { channelId } = request.params as { channelId: string };
    const query = conversationContentQuerySchema.parse(request.query ?? {});
    return listConversationContent(requireUser(request).id, { channelId }, query);
  });

  app.post("/media/bulk-downloads", async (request) => {
    await enforceRateLimit(rateLimitKey("bulk-dl", requireUser(request).id), 10, 60);
    const body = createBulkDownloadSchema.parse(request.body ?? {});
    return { job: await createBulkDownloadJob(requireUser(request).id, body) };
  });

  app.get("/media/bulk-downloads/:jobId", async (request) => {
    const { jobId } = request.params as { jobId: string };
    return { job: await getBulkDownloadJob(requireUser(request).id, jobId) };
  });

  app.post("/media/bulk-downloads/:jobId/cancel", async (request) => {
    const { jobId } = request.params as { jobId: string };
    return { job: await cancelBulkDownloadJob(requireUser(request).id, jobId) };
  });

  app.get("/media/bulk-downloads/:jobId/archive", async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const archive = await streamBulkArchive(requireUser(request).id, jobId);
    reply.header("Content-Type", archive.mimeType);
    reply.header(
      "Content-Disposition",
      `attachment; filename="${archive.filename.replace(/"/g, "")}"`,
    );
    reply.header("Cache-Control", "private, no-store");
    return reply.send(archive.buffer);
  });
}
