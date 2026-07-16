import { SOCKET_EVENTS, type MediaAttachmentDTO } from "@orrbit/shared";
import { channelRoom, getIO } from "../../websocket/emitter.js";

export function emitMediaAttachmentUpdated(
  dmConversationId: string | null,
  attachment: MediaAttachmentDTO,
  dmMessageIds: string[],
  channelId?: string | null,
): void {
  const io = getIO();
  if (!io) return;
  const payload = {
    attachment,
    dmMessageIds,
    conversationId: dmConversationId,
    channelId: channelId ?? null,
  };
  if (dmConversationId) {
    io.to(`dm:${dmConversationId}`).emit(SOCKET_EVENTS.MEDIA_ATTACHMENT_UPDATED, payload);
  }
  if (channelId) {
    io.to(channelRoom(channelId)).emit(SOCKET_EVENTS.MEDIA_ATTACHMENT_UPDATED, payload);
  }
}
