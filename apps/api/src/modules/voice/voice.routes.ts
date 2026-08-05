import {
  dmConversationIdParamSchema,
  startVoiceCallSchema,
  voiceCallIdParamSchema,
  voiceChannelIdParamSchema,
  voiceModerationSchema,
  workspaceIdParamSchema,
} from "@orrbit/shared";
import type { FastifyInstance } from "fastify";
import { enforceDualRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as callService from "./voice-call.service.js";
import { joinVoiceChannel, moderateVoiceChannel } from "./voice-channel.service.js";
import { getChannelVoicePresence, getWorkspaceVoicePresence } from "./voice-presence.service.js";

export async function voiceRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/workspaces/:workspaceId/voice-presence", async (request) => {
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    return getWorkspaceVoicePresence(requireUser(request).id, workspaceId);
  });

  app.post("/voice/channels/:channelId/join", async (request) => {
    const userId = requireUser(request).id;
    await enforceDualRateLimit(
      rateLimitKey("voice-join", userId),
      { limit: 20, windowSeconds: 60 },
      { limit: 100, windowSeconds: 3_600 },
      "VOICE_JOIN_RATE_LIMITED",
    );
    const { channelId } = voiceChannelIdParamSchema.parse(request.params);
    return joinVoiceChannel(userId, channelId);
  });

  app.get("/voice/channels/:channelId/presence", async (request) => {
    const { channelId } = voiceChannelIdParamSchema.parse(request.params);
    return getChannelVoicePresence(requireUser(request).id, channelId);
  });

  app.post("/voice/channels/:channelId/moderate", async (request) => {
    const userId = requireUser(request).id;
    await enforceDualRateLimit(
      rateLimitKey("voice-moderate", userId),
      { limit: 30, windowSeconds: 60 },
      { limit: 300, windowSeconds: 3_600 },
      "VOICE_MODERATION_RATE_LIMITED",
    );
    const { channelId } = voiceChannelIdParamSchema.parse(request.params);
    return moderateVoiceChannel(userId, channelId, voiceModerationSchema.parse(request.body));
  });

  app.post("/voice/dm/:conversationId/calls", async (request) => {
    const userId = requireUser(request).id;
    await enforceDualRateLimit(
      rateLimitKey("voice-call-start", userId),
      { limit: 10, windowSeconds: 60 },
      { limit: 40, windowSeconds: 3_600 },
      "VOICE_CALL_RATE_LIMITED",
    );
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    const { mode } = startVoiceCallSchema.parse(request.body ?? {});
    return callService.startVoiceCall(userId, conversationId, mode);
  });

  app.get("/voice/dm/:conversationId/calls", async (request) => {
    const { conversationId } = dmConversationIdParamSchema.parse(request.params);
    return {
      calls: await callService.listVoiceCallHistory(requireUser(request).id, conversationId),
    };
  });

  app.get("/voice/calls/:callId", async (request) => {
    const { callId } = voiceCallIdParamSchema.parse(request.params);
    return callService.getVoiceCall(requireUser(request).id, callId);
  });

  app.post("/voice/calls/:callId/accept", async (request) => {
    const { callId } = voiceCallIdParamSchema.parse(request.params);
    return callService.acceptVoiceCall(requireUser(request).id, callId);
  });

  app.post("/voice/calls/:callId/decline", async (request) => {
    const { callId } = voiceCallIdParamSchema.parse(request.params);
    return callService.declineVoiceCall(requireUser(request).id, callId);
  });

  app.post("/voice/calls/:callId/join", async (request) => {
    const userId = requireUser(request).id;
    await enforceDualRateLimit(
      rateLimitKey("voice-call-join", userId),
      { limit: 20, windowSeconds: 60 },
      { limit: 100, windowSeconds: 3_600 },
      "VOICE_JOIN_RATE_LIMITED",
    );
    const { callId } = voiceCallIdParamSchema.parse(request.params);
    return callService.joinVoiceCall(userId, callId);
  });

  app.post("/voice/calls/:callId/leave", async (request) => {
    const { callId } = voiceCallIdParamSchema.parse(request.params);
    return callService.leaveVoiceCall(requireUser(request).id, callId);
  });

  app.post("/voice/calls/:callId/end", async (request) => {
    const { callId } = voiceCallIdParamSchema.parse(request.params);
    return callService.endVoiceCall(requireUser(request).id, callId);
  });
}
