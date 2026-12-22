import type { Server as HttpServer } from "node:http";
import {
  CLIENT_CAPABILITIES,
  type ClientCapability,
  type CompatibilityDTO,
  channelJoinPayloadSchema,
  channelLeavePayloadSchema,
  conversationAssignmentUpdatePayloadSchema,
  conversationMessageSendPayloadSchema,
  conversationRoomPayloadSchema,
  conversationStatusUpdatePayloadSchema,
  createDmMessageSchema,
  messageSendPayloadSchema,
  presenceActivityUpdatePayloadSchema,
  presenceManualUpdatePayloadSchema,
  reactionTogglePayloadSchema,
  SOCKET_EVENTS,
  threadReplySendPayloadSchema,
  threadRoomPayloadSchema,
  threadTypingPayloadSchema,
  typingPayloadSchema,
  voiceStateUpdatePayloadSchema,
  workspaceJoinPayloadSchema,
} from "@orrbit/shared";
import type { DefaultEventsMap } from "socket.io";
import { Server as IOServer, type Socket } from "socket.io";
import { z } from "zod";
import { corsOrigins, env, isProd } from "../config/env.js";
import { clientAddress } from "../lib/client-address.js";
import { gauge, increment } from "../lib/metrics.js";
import {
  requireChannelAccess,
  requireConversationAccess,
  requireWorkspaceMembership,
} from "../lib/permissions.js";
import { prisma } from "../lib/prisma.js";
import { enforceDualRateLimit, rateLimitKey } from "../lib/rate-limit.js";
import { verifyAccessToken } from "../lib/tokens.js";
import {
  clientDescriptorFromHeaders,
  evaluateCompatibility,
} from "../modules/compatibility/compatibility.service.js";
import * as conversationService from "../modules/conversations/conversation.service.js";
import { requireActiveDmMember } from "../modules/dm/dm-access.js";
import { dmRoom } from "../modules/dm/dm-emitter.js";
import * as dmMessageService from "../modules/dm/message.service.js";
import { listPresenceViewerIds } from "../modules/dm/privacy.resolver.js";
import * as dmReactionService from "../modules/dm/reaction.service.js";
import { setDmTyping } from "../modules/dm/typing.service.js";
import * as messageService from "../modules/messages/message.service.js";
import * as reactionService from "../modules/messages/reaction.service.js";
import { assertWritesAllowed } from "../modules/operations/operations.service.js";
import { clearListening } from "../modules/presence/listening.service.js";
import * as presenceService from "../modules/presence/presence.service.js";
import { updateVoiceClientState } from "../modules/voice/voice-presence.service.js";
import {
  channelRoom,
  conversationRoom,
  emitPresenceUpdated,
  registerIO,
  threadRoom,
  userRoom,
  workspaceRoom,
} from "./emitter.js";
import {
  heartbeatSession,
  nextPresenceRevision,
  registerSession,
  renewOwnedSessions,
  SERVER_LEASE_RENEW_INTERVAL_MS,
  sweepExpiredSessions,
  unregisterSession,
} from "./presence.js";

interface SocketData {
  userId: string;
  displayName: string;
  sessionId: string | null;
  capabilities: ClientCapability[];
  compatibility: CompatibilityDTO;
  reportsCompatibility: boolean;
}

type OrrbitSocket = Socket<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, SocketData>;

/** Initialize the Socket.IO server, wire auth and event handlers. */
export function initSocketServer(httpServer: HttpServer): IOServer {
  const io = new IOServer(httpServer, {
    cors: {
      origin: corsOrigins.length > 0 ? corsOrigins : isProd ? false : true,
      credentials: true,
    },
  });

  // Handshake authentication: token supplied via socket.handshake.auth.token.
  io.use(async (socket, next) => {
    increment("orrbit_websocket_connection_attempts_total");
    try {
      await enforceDualRateLimit(
        rateLimitKey(
          "websocket-connect",
          clientAddress(
            socket.handshake.address,
            socket.handshake.headers["x-forwarded-for"],
            env.TRUST_PROXY,
          ),
        ),
        { limit: 20, windowSeconds: 60 },
        { limit: 100, windowSeconds: 3_600 },
        "WEBSOCKET_CONNECTION_RATE_LIMITED",
      );
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) throw new Error("Missing auth token");

      const payload = verifyAccessToken(token);
      if (payload.sid) {
        const session = await prisma.userSession.findFirst({
          where: {
            id: payload.sid,
            userId: payload.sub,
            revokedAt: null,
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          },
          select: { id: true },
        });
        if (!session) throw new Error("Session revoked");
      }
      const user = await prisma.user.findUnique({
        where: { id: payload.sub },
        select: {
          id: true,
          displayName: true,
          deletedAt: true,
          disabledAt: true,
          accountState: true,
        },
      });
      if (!user || user.deletedAt || user.disabledAt || user.accountState !== "active") {
        throw new Error("User not found");
      }

      socket.data.userId = user.id;
      socket.data.displayName = user.displayName;
      socket.data.sessionId = payload.sid ?? null;
      const reportsCompatibility = typeof socket.handshake.auth?.clientVersion === "string";
      const descriptor = clientDescriptorFromHeaders({
        "x-client-version": String(socket.handshake.auth?.clientVersion ?? "0.0.0"),
        "x-client-platform": String(socket.handshake.auth?.platform ?? "unknown"),
        "x-client-channel": String(socket.handshake.auth?.channel ?? "stable"),
        "x-api-contract-version": String(socket.handshake.auth?.apiContractVersion ?? ""),
        "x-local-data-schema-version": String(socket.handshake.auth?.localDataSchemaVersion ?? ""),
        "x-client-capabilities": Array.isArray(socket.handshake.auth?.capabilities)
          ? socket.handshake.auth.capabilities.join(",")
          : "",
      });
      const compatibility = await evaluateCompatibility(descriptor);
      if (
        reportsCompatibility &&
        ["update_required", "backend_temporarily_incompatible"].includes(compatibility.status)
      ) {
        throw new Error(compatibility.message);
      }
      socket.data.capabilities = descriptor.capabilities;
      socket.data.compatibility = compatibility;
      socket.data.reportsCompatibility = reportsCompatibility;
      const clientVersion = descriptor.clientVersion;
      increment("orrbit_websocket_client_connections_total", { version: clientVersion });
      next();
    } catch (err) {
      increment("orrbit_websocket_auth_failures_total");
      next(err instanceof Error ? err : new Error("Unauthorized"));
    }
  });

  io.on("connection", (socket: OrrbitSocket) => {
    void handleConnection(io, socket);
  });

  registerIO(io);
  startPresenceLeaseMonitor();
  return io;
}

let leaseMonitorTimer: ReturnType<typeof setInterval> | null = null;

export function startPresenceLeaseMonitor(): void {
  if (leaseMonitorTimer) return;
  // Server-owned renewal: live sockets keep Redis leases alive even when the
  // Electron renderer throttles its heartbeat timer in the background.
  leaseMonitorTimer = setInterval(async () => {
    try {
      await renewOwnedSessions();
      const expiredUserIds = await sweepExpiredSessions();
      for (const userId of expiredUserIds) {
        await presenceService.markUserLastSeen(userId);
        const revision = await nextPresenceRevision(userId);
        emitPresenceUpdated({
          userId,
          presenceStatus: "offline",
          isConnected: false,
          lastSeenAt: new Date().toISOString(),
          revision,
          viewerIds: await listPresenceViewerIds(userId),
        });
      }
    } catch {
      /* ignore sweep error */
    }
  }, SERVER_LEASE_RENEW_INTERVAL_MS);
  leaseMonitorTimer.unref();
}

async function handleConnection(io: IOServer, socket: OrrbitSocket): Promise<void> {
  const { userId, displayName } = socket.data;
  socket.emit(SOCKET_EVENTS.COMPATIBILITY_STATUS, socket.data.compatibility);
  gauge("orrbit_websocket_connections", io.engine.clientsCount);
  socket.onAny((event) => increment("orrbit_websocket_events_received_total", { event }));
  socket.onAnyOutgoing((event) => increment("orrbit_websocket_events_sent_total", { event }));
  const mutatingEvents = new Set<string>([
    SOCKET_EVENTS.MESSAGE_SEND,
    SOCKET_EVENTS.THREAD_REPLY_SEND,
    SOCKET_EVENTS.REACTION_TOGGLE,
    SOCKET_EVENTS.CONVERSATION_MESSAGE_SEND,
    SOCKET_EVENTS.CONVERSATION_STATUS_UPDATE,
    SOCKET_EVENTS.CONVERSATION_ASSIGNMENT_UPDATE,
    SOCKET_EVENTS.DM_MESSAGE_SEND,
    SOCKET_EVENTS.DM_REACTION_TOGGLE,
  ]);
  const eventCapabilities = new Map<string, ClientCapability>([
    [SOCKET_EVENTS.THREAD_REPLY_SEND, CLIENT_CAPABILITIES.THREADS],
    [SOCKET_EVENTS.REACTION_TOGGLE, CLIENT_CAPABILITIES.REACTIONS],
    [SOCKET_EVENTS.DM_REACTION_TOGGLE, CLIENT_CAPABILITIES.REACTIONS],
  ]);
  socket.use(async ([event], next) => {
    try {
      const requiredCapability = eventCapabilities.get(event);
      if (
        requiredCapability &&
        socket.data.reportsCompatibility &&
        !socket.data.capabilities.includes(requiredCapability)
      ) {
        throw new Error(`Client capability required: ${requiredCapability}`);
      }
      await enforceDualRateLimit(
        rateLimitKey("websocket-event", userId),
        { limit: mutatingEvents.has(event) ? 40 : 120, windowSeconds: 10 },
        { limit: mutatingEvents.has(event) ? 500 : 2_000, windowSeconds: 300 },
        "WEBSOCKET_EVENT_RATE_LIMITED",
      );
      if (mutatingEvents.has(event)) await assertWritesAllowed();
      next();
    } catch (error) {
      next(error instanceof Error ? error : new Error("Maintenance mode"));
    }
  });

  socket.join(userRoom(userId));
  const { wentOnline } = await registerSession(
    userId,
    socket.id,
    socket.handshake.auth?.activityState === "idle" ? "idle" : "active",
  );
  const displayStatus = await presenceService.loadPresenceOnConnect(userId);

  if (wentOnline) {
    const revision = await nextPresenceRevision(userId);
    emitPresenceUpdated({
      userId,
      presenceStatus: displayStatus,
      isConnected: true,
      lastSeenAt: null,
      revision,
      viewerIds: await listPresenceViewerIds(userId),
    });
  }

  socket.on(SOCKET_EVENTS.PRESENCE_HEARTBEAT, async () => {
    // Repair path only — server lease monitor is authoritative for renewal.
    await heartbeatSession(userId, socket.id);
  });

  // --- Join a workspace room (for workspace-scoped broadcasts) ---
  socket.on(SOCKET_EVENTS.WORKSPACE_JOIN, async (raw, ack?: (res: unknown) => void) => {
    try {
      const { workspaceId } = workspaceJoinPayloadSchema.parse(raw);
      await requireWorkspaceMembership(userId, workspaceId);
      await socket.join(workspaceRoom(workspaceId));
      ack?.({ ok: true });
    } catch (err) {
      emitError(socket, err, ack);
    }
  });

  // --- Join a channel room after a server-side access check ---
  socket.on(SOCKET_EVENTS.CHANNEL_JOIN, async (raw, ack?: (res: unknown) => void) => {
    try {
      const { channelId } = channelJoinPayloadSchema.parse(raw);
      await requireChannelAccess(userId, channelId);
      await socket.join(channelRoom(channelId));
      socket.to(channelRoom(channelId)).emit(SOCKET_EVENTS.CHANNEL_USER_JOINED, {
        channelId,
        userId,
        displayName,
      });
      ack?.({ ok: true });
    } catch (err) {
      emitError(socket, err, ack);
    }
  });

  socket.on(SOCKET_EVENTS.CHANNEL_LEAVE, async (raw, ack?: (res: unknown) => void) => {
    try {
      const { channelId } = channelLeavePayloadSchema.parse(raw);
      const room = channelRoom(channelId);
      const wasInRoom = socket.rooms.has(room);
      await socket.leave(room);
      // Only broadcast leave if this socket was actually in the room (prevents spoofing).
      if (wasInRoom) {
        socket.to(room).emit(SOCKET_EVENTS.CHANNEL_USER_LEFT, {
          channelId,
          userId,
          displayName,
        });
      }
      ack?.({ ok: true });
    } catch (err) {
      emitError(socket, err, ack);
    }
  });

  // --- Conversation rooms and persisted mutations ---
  socket.on(SOCKET_EVENTS.CONVERSATION_JOIN, async (raw, ack?: (res: unknown) => void) => {
    let conversationId: string | undefined;
    try {
      ({ conversationId } = conversationRoomPayloadSchema.parse(raw));
      await requireConversationAccess(userId, conversationId);
      await socket.join(conversationRoom(conversationId));
      ack?.({ ok: true });
    } catch (err) {
      if (conversationId) await socket.leave(conversationRoom(conversationId));
      emitError(socket, err, ack);
    }
  });

  socket.on(SOCKET_EVENTS.CONVERSATION_LEAVE, async (raw, ack?: (res: unknown) => void) => {
    try {
      const { conversationId } = conversationRoomPayloadSchema.parse(raw);
      await socket.leave(conversationRoom(conversationId));
      ack?.({ ok: true });
    } catch (err) {
      emitError(socket, err, ack);
    }
  });

  socket.on(SOCKET_EVENTS.CONVERSATION_MESSAGE_SEND, async (raw, ack?: (res: unknown) => void) => {
    let conversationId: string | undefined;
    try {
      const payload = conversationMessageSendPayloadSchema.parse(raw);
      conversationId = payload.conversationId;
      const message = await conversationService.createConversationMessage(userId, conversationId, {
        content: payload.content,
        type: payload.type,
        mentionedUserIds: payload.mentionedUserIds,
      });
      ack?.({ ok: true, message });
    } catch (err) {
      if (conversationId) await socket.leave(conversationRoom(conversationId));
      emitError(socket, err, ack);
    }
  });

  socket.on(SOCKET_EVENTS.CONVERSATION_STATUS_UPDATE, async (raw, ack?: (res: unknown) => void) => {
    let conversationId: string | undefined;
    try {
      const payload = conversationStatusUpdatePayloadSchema.parse(raw);
      conversationId = payload.conversationId;
      const conversation = await conversationService.updateConversationStatus(
        userId,
        conversationId,
        {
          status: payload.status,
        },
      );
      ack?.({ ok: true, conversation });
    } catch (err) {
      if (conversationId) await socket.leave(conversationRoom(conversationId));
      emitError(socket, err, ack);
    }
  });

  socket.on(
    SOCKET_EVENTS.CONVERSATION_ASSIGNMENT_UPDATE,
    async (raw, ack?: (res: unknown) => void) => {
      let conversationId: string | undefined;
      try {
        const payload = conversationAssignmentUpdatePayloadSchema.parse(raw);
        conversationId = payload.conversationId;
        const conversation = await conversationService.assignConversation(userId, conversationId, {
          assignedUserId: payload.assignedUserId,
          assignedTeamId: payload.assignedTeamId,
        });
        ack?.({ ok: true, conversation });
      } catch (err) {
        if (conversationId) await socket.leave(conversationRoom(conversationId));
        emitError(socket, err, ack);
      }
    },
  );

  // --- Conversation typing indicators (ephemeral; access checked) ---
  socket.on(SOCKET_EVENTS.CONVERSATION_TYPING_START, async (raw) => {
    await emitConversationTyping(socket, raw, true);
  });

  socket.on(SOCKET_EVENTS.CONVERSATION_TYPING_STOP, async (raw) => {
    await emitConversationTyping(socket, raw, false);
  });

  // --- Send a message (persisted + broadcast via the message service) ---
  socket.on(SOCKET_EVENTS.MESSAGE_SEND, async (raw, ack?: (res: unknown) => void) => {
    try {
      const payload = messageSendPayloadSchema.parse(raw);
      const message = await messageService.createMessage(userId, payload.channelId, {
        content: payload.content,
        parentId: payload.parentId ?? null,
        replyToMessageId: payload.replyToMessageId ?? null,
        quotedMessageIds: payload.quotedMessageIds,
        mentionedUserIds: payload.mentionedUserIds,
        mentionedChannelIds: payload.mentionedChannelIds,
        clientMessageId: payload.clientMessageId,
        attachmentIds: payload.attachmentIds,
        attachmentSpoilers: payload.attachmentSpoilers,
        captions: payload.captions,
        temporary: payload.temporary,
      });
      // Broadcast happens inside the service; ack returns the created message.
      ack?.({ ok: true, message });
    } catch (err) {
      emitError(socket, err, ack);
    }
  });

  // --- Typing indicators (ephemeral; not persisted) ---
  socket.on(SOCKET_EVENTS.MESSAGE_TYPING_START, async (raw) => {
    try {
      const { channelId } = typingPayloadSchema.parse(raw);
      await requireChannelAccess(userId, channelId);
      socket.to(channelRoom(channelId)).emit(SOCKET_EVENTS.TYPING_UPDATE, {
        channelId,
        userId,
        displayName,
        isTyping: true,
      });
    } catch {
      /* ignore malformed / unauthorized typing events */
    }
  });

  socket.on(SOCKET_EVENTS.MESSAGE_TYPING_STOP, async (raw) => {
    try {
      const { channelId } = typingPayloadSchema.parse(raw);
      await requireChannelAccess(userId, channelId);
      socket.to(channelRoom(channelId)).emit(SOCKET_EVENTS.TYPING_UPDATE, {
        channelId,
        userId,
        displayName,
        isTyping: false,
      });
    } catch {
      /* ignore malformed / unauthorized typing events */
    }
  });

  socket.on(SOCKET_EVENTS.THREAD_JOIN, async (raw, ack?: (res: unknown) => void) => {
    try {
      const { threadRootMessageId } = threadRoomPayloadSchema.parse(raw);
      const root = await prisma.message.findFirst({
        where: { id: threadRootMessageId, deletedAt: null, parentId: null },
        select: { channelId: true },
      });
      if (!root) throw new Error("Thread not found");
      await requireChannelAccess(userId, root.channelId);
      await socket.join(threadRoom(threadRootMessageId));
      ack?.({ ok: true });
    } catch (err) {
      emitError(socket, err, ack);
    }
  });

  socket.on(SOCKET_EVENTS.THREAD_LEAVE, async (raw, ack?: (res: unknown) => void) => {
    try {
      const { threadRootMessageId } = threadRoomPayloadSchema.parse(raw);
      await socket.leave(threadRoom(threadRootMessageId));
      ack?.({ ok: true });
    } catch (err) {
      emitError(socket, err, ack);
    }
  });

  socket.on(SOCKET_EVENTS.THREAD_REPLY_SEND, async (raw, ack?: (res: unknown) => void) => {
    try {
      const payload = threadReplySendPayloadSchema.parse(raw);
      const message = await messageService.createThreadReply(
        userId,
        payload.channelId,
        payload.threadRootMessageId,
        {
          content: payload.content,
          mentionedUserIds: payload.mentionedUserIds,
          mentionedChannelIds: payload.mentionedChannelIds,
        },
      );
      ack?.({ ok: true, message });
    } catch (err) {
      emitError(socket, err, ack);
    }
  });

  socket.on(SOCKET_EVENTS.THREAD_TYPING_START, async (raw) => {
    try {
      const { channelId, threadRootMessageId } = threadTypingPayloadSchema.parse(raw);
      await requireChannelAccess(userId, channelId);
      socket.to(threadRoom(threadRootMessageId)).emit(SOCKET_EVENTS.THREAD_TYPING_UPDATE, {
        channelId,
        threadRootMessageId,
        userId,
        displayName,
        isTyping: true,
      });
    } catch {
      /* ignore */
    }
  });

  socket.on(SOCKET_EVENTS.THREAD_TYPING_STOP, async (raw) => {
    try {
      const { channelId, threadRootMessageId } = threadTypingPayloadSchema.parse(raw);
      await requireChannelAccess(userId, channelId);
      socket.to(threadRoom(threadRootMessageId)).emit(SOCKET_EVENTS.THREAD_TYPING_UPDATE, {
        channelId,
        threadRootMessageId,
        userId,
        displayName,
        isTyping: false,
      });
    } catch {
      /* ignore */
    }
  });

  socket.on(SOCKET_EVENTS.REACTION_TOGGLE, async (raw, ack?: (res: unknown) => void) => {
    try {
      const payload = reactionTogglePayloadSchema.parse(raw);
      await requireChannelAccess(userId, payload.channelId);
      const result = await reactionService.toggleMessageReaction(
        userId,
        payload.messageId,
        payload.emoji,
      );
      ack?.({ ok: true, ...result });
    } catch (err) {
      emitError(socket, err, ack);
    }
  });

  // --- Manual presence preference (persisted) ---
  const handleManualPresence = async (raw: unknown) => {
    const { status } = presenceManualUpdatePayloadSchema.parse(raw);
    await presenceService.updateUserPresence(userId, status, socket.id);
  };

  socket.on(SOCKET_EVENTS.PRESENCE_MANUAL_UPDATE, async (raw) => {
    try {
      await handleManualPresence(raw);
    } catch {
      /* ignore malformed presence events */
    }
  });

  socket.on(SOCKET_EVENTS.PRESENCE_UPDATE, async (raw) => {
    try {
      await handleManualPresence(raw);
    } catch {
      /* ignore malformed presence events */
    }
  });

  socket.on(SOCKET_EVENTS.PRESENCE_ACTIVITY_UPDATE, async (raw) => {
    try {
      const { activityState } = presenceActivityUpdatePayloadSchema.parse(raw);
      await presenceService.updateActivityState(userId, activityState, socket.id);
    } catch {
      /* ignore malformed presence events */
    }
  });

  const dmRoomPayload = z.object({ conversationId: z.string().uuid() });

  socket.on(SOCKET_EVENTS.DM_JOIN, async (raw, ack?: (res: unknown) => void) => {
    try {
      const { conversationId } = dmRoomPayload.parse(raw);
      await requireActiveDmMember(userId, conversationId);
      await socket.join(dmRoom(conversationId));
      ack?.({ ok: true });
    } catch (err) {
      emitError(socket, err, ack);
    }
  });

  socket.on(SOCKET_EVENTS.DM_LEAVE, async (raw) => {
    try {
      const { conversationId } = dmRoomPayload.parse(raw);
      await socket.leave(dmRoom(conversationId));
    } catch {
      /* ignore */
    }
  });

  socket.on(SOCKET_EVENTS.DM_MESSAGE_SEND, async (raw, ack?: (res: unknown) => void) => {
    try {
      const envelope = z.object({ conversationId: z.string().uuid() }).passthrough().parse(raw);
      const input = createDmMessageSchema.parse(envelope);
      const message = await dmMessageService.createDmMessage(
        userId,
        envelope.conversationId,
        input,
      );
      ack?.({ ok: true, message });
    } catch (err) {
      emitError(socket, err, ack);
    }
  });

  socket.on(SOCKET_EVENTS.DM_TYPING_START, async (raw) => {
    try {
      const { conversationId } = dmRoomPayload.parse(raw);
      await setDmTyping(userId, conversationId, true);
    } catch {
      /* ignore */
    }
  });

  socket.on(SOCKET_EVENTS.DM_TYPING_STOP, async (raw) => {
    try {
      const { conversationId } = dmRoomPayload.parse(raw);
      await setDmTyping(userId, conversationId, false);
    } catch {
      /* ignore */
    }
  });

  socket.on(SOCKET_EVENTS.DM_REACTION_TOGGLE, async (raw, ack?: (res: unknown) => void) => {
    try {
      const payload = z
        .object({ messageId: z.string().uuid(), emoji: z.string().min(1).max(32) })
        .parse(raw);
      const reactions = await dmReactionService.toggleDmReaction(
        userId,
        payload.messageId,
        payload.emoji,
      );
      ack?.({ ok: true, reactions });
    } catch (err) {
      emitError(socket, err, ack);
    }
  });

  socket.on(SOCKET_EVENTS.VOICE_STATE_UPDATE, async (raw, ack?: (res: unknown) => void) => {
    try {
      const payload = voiceStateUpdatePayloadSchema.parse(raw);
      await updateVoiceClientState(userId, payload);
      ack?.({ ok: true });
    } catch (err) {
      emitError(socket, err, ack);
    }
  });

  socket.on("disconnect", async (reason) => {
    increment("orrbit_websocket_disconnects_total", { reason });
    gauge("orrbit_websocket_connections", Math.max(0, io.engine.clientsCount - 1));
    const { wentOffline } = await unregisterSession(userId, socket.id);
    if (wentOffline) {
      await presenceService.markUserLastSeen(userId);
      await clearListening(userId).catch(() => undefined);
      const revision = await nextPresenceRevision(userId);
      emitPresenceUpdated({
        userId,
        presenceStatus: "offline",
        isConnected: false,
        lastSeenAt: new Date().toISOString(),
        revision,
        viewerIds: await listPresenceViewerIds(userId),
      });
    }
  });
}

function emitError(socket: OrrbitSocket, err: unknown, ack?: (res: unknown) => void): void {
  const message = err instanceof Error ? err.message : "Unexpected error";
  increment("orrbit_websocket_errors_total", {
    reason: err instanceof Error ? err.name : "unknown",
  });
  ack?.({ ok: false, error: message });
  socket.emit(SOCKET_EVENTS.ERROR, { message });
}

async function emitConversationTyping(
  socket: OrrbitSocket,
  raw: unknown,
  isTyping: boolean,
): Promise<void> {
  let conversationId: string | undefined;
  try {
    ({ conversationId } = conversationRoomPayloadSchema.parse(raw));
    await requireConversationAccess(socket.data.userId, conversationId);
    socket.to(conversationRoom(conversationId)).emit(SOCKET_EVENTS.CONVERSATION_TYPING_UPDATE, {
      conversationId,
      userId: socket.data.userId,
      displayName: socket.data.displayName,
      isTyping,
    });
  } catch (err) {
    if (conversationId) await socket.leave(conversationRoom(conversationId));
    emitError(socket, err);
  }
}
