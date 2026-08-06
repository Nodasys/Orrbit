import {
  contactRequestSchema,
  createDmMessageSchema,
  createGroupConversationSchema,
  dmConversationIdParamSchema,
  dmDraftSchema,
  dmMessageIdParamSchema,
  dmMuteSchema,
  dmNotificationSettingsSchema,
  dmReportSchema,
  dmSearchQuerySchema,
  dmThreadFollowSchema,
  dmTransferOwnershipSchema,
  forwardDmMessagesSchema,
  globalUserSearchQuerySchema,
  groupMemberSchema,
  listDmConversationsQuerySchema,
  listDmMessagesQuerySchema,
  markDmReadSchema,
  nicknameSchema,
  privateNoteSchema,
  resolveDirectConversationSchema,
  saveMessageSchema,
  toggleDmReactionSchema,
  updateDmMessageSchema,
  updateGroupSchema,
} from "@orrbit/shared";
import type { FastifyInstance } from "fastify";
import { BadRequestError, TooManyRequestsError } from "../../lib/errors.js";
import { enforceDualRateLimit, enforceRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import { clientDescriptorFromHeaders } from "../compatibility/compatibility.service.js";
import * as blockService from "./block.service.js";
import { getDmCapabilities } from "./capabilities.service.js";
import * as contactService from "./contact.service.js";
import * as conversationService from "./conversation.service.js";
import * as draftService from "./draft.service.js";
import * as forwardService from "./forward.service.js";
import * as groupIconService from "./group-icon.service.js";
import { GROUP_ICON_MAX_BYTES } from "./group-icon.service.js";
import * as groupService from "./group.service.js";
import * as messageService from "./message.service.js";
import * as pinService from "./pin.service.js";
import { loadDmPrivacy } from "./privacy.resolver.js";
import * as profileExtras from "./profile-extras.service.js";
import * as reactionService from "./reaction.service.js";
import * as readService from "./read.service.js";
import * as requestService from "./request.service.js";
import * as revisionService from "./revision.service.js";
import * as savedService from "./saved.service.js";
import * as searchService from "./search.service.js";
import * as threadService from "./thread.service.js";
import { setDmTyping } from "./typing.service.js";
import * as userSearchService from "./user-search.service.js";

export async function dmRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/dm/capabilities", async () => getDmCapabilities());

  app.get("/dm/users/search", async (request) => {
    const user = requireUser(request);
    try {
      await enforceRateLimit(
        rateLimitKey("dm-user-search", user.id),
        60,
        60,
        "SEARCH_RATE_LIMITED",
      );
    } catch (cause) {
      if (cause instanceof TooManyRequestsError) {
        await recordSecurityAudit({
          userId: user.id,
          action: "global_user_search.rate_limited",
          ipAddress: request.ip,
          userAgent: request.headers["user-agent"],
        });
      }
      throw cause;
    }
    return userSearchService.searchUsers(user.id, globalUserSearchQuerySchema.parse(request.query));
  });

  app.get("/dm/conversations", async (request) => {
    const query = listDmConversationsQuerySchema.parse(request.query);
    return conversationService.listConversations(requireUser(request).id, query);
  });

  app.post("/dm/conversations/direct", async (request) => {
    await enforceDualRateLimit(
      rateLimitKey("dm-start", requireUser(request).id),
      { limit: 10, windowSeconds: 60 },
      { limit: 50, windowSeconds: 3_600 },
      "DM_START_RATE_LIMITED",
    );
    const body = resolveDirectConversationSchema.parse(request.body);
    return conversationService.resolveOrCreateDirect(requireUser(request).id, body);
  });

  app.post("/dm/conversations/group", async (request) => {
    await enforceDualRateLimit(
      rateLimitKey("dm-group", requireUser(request).id),
      { limit: 5, windowSeconds: 60 },
      { limit: 20, windowSeconds: 3_600 },
      "DM_GROUP_RATE_LIMITED",
    );
    const body = createGroupConversationSchema.parse(request.body);
    return conversationService.createGroupConversation(requireUser(request).id, body);
  });

  app.get("/dm/conversations/:conversationId", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    return conversationService.getConversation(requireUser(request).id, conversationId);
  });

  app.post("/dm/conversations/:conversationId/archive", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    return conversationService.setArchived(requireUser(request).id, conversationId, true);
  });

  app.post("/dm/conversations/:conversationId/unarchive", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    return conversationService.setArchived(requireUser(request).id, conversationId, false);
  });

  app.post("/dm/conversations/:conversationId/pin", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    return conversationService.setPinned(requireUser(request).id, conversationId, true);
  });

  app.post("/dm/conversations/:conversationId/unpin", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    return conversationService.setPinned(requireUser(request).id, conversationId, false);
  });

  app.patch("/dm/conversations/:conversationId/notifications", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    const body = dmNotificationSettingsSchema.parse(request.body);
    return conversationService.updateNotificationSettings(
      requireUser(request).id,
      conversationId,
      body,
    );
  });

  app.post("/dm/conversations/:conversationId/mute", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    const body = dmMuteSchema.parse(request.body);
    return conversationService.muteConversation(
      requireUser(request).id,
      conversationId,
      body.durationMinutes,
      body.muteBadge,
    );
  });

  app.get("/dm/conversations/:conversationId/messages", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    const query = listDmMessagesQuerySchema.parse(request.query);
    return messageService.listDmMessages(requireUser(request).id, conversationId, query);
  });

  app.post("/dm/conversations/:conversationId/messages", async (request) => {
    await enforceRateLimit(rateLimitKey("dm-send", requireUser(request).id), 60, 60);
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    const body = createDmMessageSchema.parse(request.body);
    return messageService.createDmMessage(
      requireUser(request).id,
      conversationId,
      body,
      clientDescriptorFromHeaders(request.headers).capabilities,
    );
  });

  app.patch("/dm/messages/:messageId", async (request) => {
    await enforceRateLimit(rateLimitKey("dm-edit", requireUser(request).id), 30, 60);
    const { messageId } = dmMessageIdParamSchema.parse(request.params);
    const body = updateDmMessageSchema.parse(request.body);
    return messageService.updateDmMessage(requireUser(request).id, messageId, body);
  });

  app.get("/dm/messages/:messageId/revisions", async (request) => {
    const { messageId } = dmMessageIdParamSchema.parse(request.params);
    return {
      revisions: await revisionService.listRevisions(requireUser(request).id, messageId),
    };
  });

  app.post("/dm/messages/forward", async (request) => {
    await enforceRateLimit(rateLimitKey("dm-forward", requireUser(request).id), 20, 60);
    const body = forwardDmMessagesSchema.parse(request.body);
    return forwardService.forwardDmMessages(requireUser(request).id, body);
  });

  app.post("/dm/messages/:messageId/thread", async (request) => {
    const { messageId } = dmMessageIdParamSchema.parse(request.params);
    return threadService.ensureThreadRoot(requireUser(request).id, messageId);
  });

  app.get("/dm/messages/:rootId/thread/replies", async (request) => {
    const { rootId } = request.params as { rootId: string };
    const query = listDmMessagesQuerySchema.parse(request.query);
    return threadService.listThreadReplies(requireUser(request).id, rootId, {
      before: query.before,
      after: query.after,
      limit: query.limit,
    });
  });

  app.post("/dm/messages/:rootId/thread/follow", async (request) => {
    const { rootId } = request.params as { rootId: string };
    const body = dmThreadFollowSchema.parse(request.body ?? {});
    return threadService.followThread(requireUser(request).id, rootId, body.muted);
  });

  app.delete("/dm/messages/:rootId/thread/follow", async (request) => {
    const { rootId } = request.params as { rootId: string };
    await threadService.unfollowThread(requireUser(request).id, rootId);
    return { ok: true };
  });

  app.delete("/dm/messages/:messageId/everyone", async (request) => {
    const { messageId } = dmMessageIdParamSchema.parse(request.params);
    await messageService.deleteDmMessageForEveryone(requireUser(request).id, messageId);
    return { ok: true };
  });

  app.delete("/dm/messages/:messageId/me", async (request) => {
    const { messageId } = dmMessageIdParamSchema.parse(request.params);
    await messageService.hideDmMessageForMe(requireUser(request).id, messageId);
    return { ok: true };
  });

  app.post("/dm/messages/:messageId/reactions", async (request) => {
    await enforceDualRateLimit(
      rateLimitKey("dm-react", requireUser(request).id),
      { limit: 30, windowSeconds: 10 },
      { limit: 300, windowSeconds: 300 },
      "REACTION_RATE_LIMITED",
    );
    const { messageId } = dmMessageIdParamSchema.parse(request.params);
    const body = toggleDmReactionSchema.parse(request.body);
    const reactions = await reactionService.toggleDmReaction(
      requireUser(request).id,
      messageId,
      body.emoji,
    );
    return { reactions };
  });

  app.post("/dm/conversations/:conversationId/read", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    const body = markDmReadSchema.parse(request.body);
    await readService.markDmRead(requireUser(request).id, conversationId, body.lastReadMessageId);
    return { ok: true };
  });

  app.put("/dm/conversations/:conversationId/draft", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    const body = dmDraftSchema.parse(request.body);
    return draftService.upsertDraft(
      requireUser(request).id,
      conversationId,
      body.content,
      body.replyToMessageId,
    );
  });

  app.get("/dm/conversations/:conversationId/draft", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    return draftService.getDraft(requireUser(request).id, conversationId);
  });

  app.get("/dm/conversations/:conversationId/search", async (request) => {
    await enforceRateLimit(rateLimitKey("dm-search", requireUser(request).id), 30, 60);
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    const query = dmSearchQuerySchema.parse(request.query);
    return searchService.searchInConversation(requireUser(request).id, conversationId, query);
  });

  app.get("/dm/search", async (request) => {
    await enforceRateLimit(rateLimitKey("dm-search", requireUser(request).id), 30, 60);
    const query = dmSearchQuerySchema.parse(request.query);
    return searchService.searchAllDm(requireUser(request).id, query);
  });

  app.get("/dm/requests", async (request) => {
    return { requests: await requestService.listMessageRequests(requireUser(request).id) };
  });

  app.post("/dm/requests/:requestId/accept", async (request) => {
    const { requestId } = request.params as { requestId: string };
    return requestService.acceptMessageRequest(requireUser(request).id, requestId);
  });

  app.post("/dm/requests/:requestId/decline", async (request) => {
    const { requestId } = request.params as { requestId: string };
    await requestService.declineMessageRequest(requireUser(request).id, requestId);
    return { ok: true };
  });

  app.post("/dm/requests/:requestId/block", async (request) => {
    const { requestId } = request.params as { requestId: string };
    await requestService.blockFromRequest(requireUser(request).id, requestId);
    return { ok: true };
  });

  app.get("/dm/contacts", async (request) => contactService.listContacts(requireUser(request).id));

  app.post("/dm/contacts", async (request) => {
    const user = requireUser(request);
    try {
      await enforceRateLimit(
        rateLimitKey("dm-contact", user.id),
        20,
        3600,
        "CONTACT_REQUEST_RATE_LIMITED",
      );
    } catch (cause) {
      if (cause instanceof TooManyRequestsError) {
        await recordSecurityAudit({
          userId: user.id,
          action: "contact_request.rate_limited",
          ipAddress: request.ip,
          userAgent: request.headers["user-agent"],
        });
      }
      throw cause;
    }
    const body = contactRequestSchema.parse(request.body);
    return contactService.sendContactRequest(user.id, body.userId);
  });

  app.post("/dm/contacts/:requestId/accept", async (request) => {
    const { requestId } = request.params as { requestId: string };
    return contactService.acceptContactRequest(requireUser(request).id, requestId);
  });

  app.post("/dm/contacts/:requestId/decline", async (request) => {
    const { requestId } = request.params as { requestId: string };
    await contactService.declineContactRequest(requireUser(request).id, requestId);
    return { ok: true };
  });

  app.delete("/dm/contacts/:requestId", async (request) => {
    const { requestId } = request.params as { requestId: string };
    await contactService.cancelContactRequest(requireUser(request).id, requestId);
    return { ok: true };
  });

  app.delete("/dm/contacts/user/:userId", async (request) => {
    const { userId } = request.params as { userId: string };
    await contactService.removeContact(requireUser(request).id, userId);
    return { ok: true };
  });

  app.get("/dm/blocks", async (request) => ({
    blocked: await blockService.listBlockedUsers(requireUser(request).id),
  }));

  app.post("/dm/blocks/:userId", async (request) => {
    const { userId } = request.params as { userId: string };
    await blockService.blockUser(requireUser(request).id, userId);
    return { ok: true };
  });

  app.delete("/dm/blocks/:userId", async (request) => {
    const { userId } = request.params as { userId: string };
    await blockService.unblockUser(requireUser(request).id, userId);
    return { ok: true };
  });

  app.patch("/dm/conversations/:conversationId/group", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    const body = updateGroupSchema.parse(request.body);
    return groupService.updateGroup(requireUser(request).id, conversationId, body);
  });

  app.post("/dm/conversations/:conversationId/icon", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    const file = await request.file({
      limits: { fileSize: GROUP_ICON_MAX_BYTES },
    });
    if (!file) throw new BadRequestError("Icon file is required");
    return groupIconService.uploadGroupIcon(requireUser(request).id, conversationId, file);
  });

  app.delete("/dm/conversations/:conversationId/icon", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    return groupIconService.removeGroupIcon(requireUser(request).id, conversationId);
  });

  app.post("/dm/conversations/:conversationId/members", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    const body = groupMemberSchema.parse(request.body);
    return groupService.addGroupMember(requireUser(request).id, conversationId, body.userId);
  });

  app.delete("/dm/conversations/:conversationId/members/:userId", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    const { userId } = request.params as { userId: string };
    return groupService.removeGroupMember(requireUser(request).id, conversationId, userId);
  });

  app.post("/dm/conversations/:conversationId/leave", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    await groupService.leaveGroup(requireUser(request).id, conversationId);
    return { ok: true };
  });

  app.post("/dm/conversations/:conversationId/transfer", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    const body = dmTransferOwnershipSchema.parse(request.body);
    return groupService.transferOwnership(requireUser(request).id, conversationId, body.userId);
  });

  app.post("/dm/messages/:messageId/pin", async (request) => {
    const { messageId } = dmMessageIdParamSchema.parse(request.params);
    return pinService.pinMessage(requireUser(request).id, messageId);
  });

  app.delete("/dm/messages/:messageId/pin", async (request) => {
    const { messageId } = dmMessageIdParamSchema.parse(request.params);
    await pinService.unpinMessage(requireUser(request).id, messageId);
    return { ok: true };
  });

  app.get("/dm/conversations/:conversationId/pins", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    return { pins: await pinService.listPinnedMessages(requireUser(request).id, conversationId) };
  });

  app.post("/dm/messages/:messageId/save", async (request) => {
    const { messageId } = dmMessageIdParamSchema.parse(request.params);
    const body = saveMessageSchema.parse(request.body ?? {});
    return savedService.saveMessage(requireUser(request).id, messageId, body.note);
  });

  app.delete("/dm/messages/:messageId/save", async (request) => {
    const { messageId } = dmMessageIdParamSchema.parse(request.params);
    await savedService.unsaveMessage(requireUser(request).id, messageId);
    return { ok: true };
  });

  app.get("/dm/saved", async (request) => ({
    saved: await savedService.listSavedMessages(requireUser(request).id),
  }));

  app.put("/dm/users/:userId/nickname", async (request) => {
    const { userId } = request.params as { userId: string };
    const body = nicknameSchema.parse(request.body);
    return profileExtras.setNickname(requireUser(request).id, userId, body.nickname);
  });

  app.delete("/dm/users/:userId/nickname", async (request) => {
    const { userId } = request.params as { userId: string };
    await profileExtras.clearNickname(requireUser(request).id, userId);
    return { ok: true };
  });

  app.put("/dm/users/:userId/note", async (request) => {
    const { userId } = request.params as { userId: string };
    const body = privateNoteSchema.parse(request.body);
    return profileExtras.setPrivateNote(requireUser(request).id, userId, body.note);
  });

  app.get("/dm/users/:userId/note", async (request) => {
    const { userId } = request.params as { userId: string };
    return { note: await profileExtras.getPrivateNote(requireUser(request).id, userId) };
  });

  app.post("/dm/reports", async (request) => {
    await enforceRateLimit(rateLimitKey("dm-report", requireUser(request).id), 10, 3600);
    const body = dmReportSchema.parse(request.body);
    return profileExtras.createReport(requireUser(request).id, body);
  });

  app.post("/reports", async (request) => {
    await enforceRateLimit(rateLimitKey("content-report", requireUser(request).id), 10, 3600);
    return profileExtras.createReport(requireUser(request).id, dmReportSchema.parse(request.body));
  });

  app.get("/dm/privacy", async (request) => loadDmPrivacy(requireUser(request).id));

  app.post("/dm/conversations/:conversationId/typing", async (request) => {
    await enforceRateLimit(rateLimitKey("dm-typing", requireUser(request).id), 30, 60);
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    const body = (request.body ?? {}) as { typing?: boolean };
    await setDmTyping(requireUser(request).id, conversationId, body.typing !== false);
    return { ok: true };
  });
}
