import type { DmMessageDTO } from "@orrbit/shared";

function normalizeDmMessage(message: DmMessageDTO): DmMessageDTO {
  return {
    ...message,
    reactions: message.reactions ?? [],
    attachments: message.attachments ?? [],
    replyTo: message.replyTo ?? null,
    sender: message.sender ?? null,
    parentId: message.parentId ?? null,
    quotations: message.quotations ?? [],
    thread: message.thread ?? null,
    forward: message.forward ?? null,
    revisionCount: message.revisionCount ?? 0,
  };
}

export function mergeDmMessages(current: DmMessageDTO[], incoming: DmMessageDTO[]): DmMessageDTO[] {
  const next = new Map(current.map((message) => [message.id, message]));
  for (const raw of incoming) {
    const message = normalizeDmMessage(raw);
    if (message.clientMessageId) {
      for (const existing of next.values()) {
        if (
          existing.id !== message.id &&
          existing.clientMessageId === message.clientMessageId &&
          existing.senderId === message.senderId
        ) {
          next.delete(existing.id);
        }
      }
    }
    const previous = next.get(message.id);
    next.set(message.id, {
      ...previous,
      ...message,
      deliveryState: message.deliveryState ?? previous?.deliveryState ?? "sent",
    });
  }
  return [...next.values()].sort((a, b) => {
    try {
      const left = BigInt(a.sequence);
      const right = BigInt(b.sequence);
      if (left !== right) return left < right ? -1 : 1;
    } catch {
      /* temporary or legacy sequence; use creation time below */
    }
    return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
  });
}

export function shouldIncrementDmUnread(input: {
  isOwn: boolean;
  isActive: boolean;
  wasPresent: boolean;
}): boolean {
  return !input.isOwn && !input.isActive && !input.wasPresent;
}
