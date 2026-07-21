import type { ContactDTO } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { NOTIFICATION_TYPES } from "@orrbit/shared";
import { createNotification } from "../notifications/notification.service.js";
import { loadDmPrivacy } from "./privacy.resolver.js";
import { assertNotBlocked } from "./dm-access.js";
import { toDmUserSummary } from "./dm-mapper.js";
import { emitDmContactUpdated } from "./dm-emitter.js";

const userSelect = {
  id: true,
  username: true,
  displayName: true,
  avatarUrl: true,
  customStatus: true,
  presenceStatus: true,
} as const;

export async function listContacts(userId: string): Promise<{
  contacts: ContactDTO[];
  incoming: ContactDTO[];
  outgoing: ContactDTO[];
}> {
  const rows = await prisma.contactRelationship.findMany({
    where: {
      OR: [{ ownerId: userId }, { peerId: userId }],
      status: { in: ["pending", "accepted"] },
    },
    include: {
      owner: { select: userSelect },
      peer: { select: userSelect },
    },
    orderBy: { updatedAt: "desc" },
  });

  const contacts: ContactDTO[] = [];
  const incoming: ContactDTO[] = [];
  const outgoing: ContactDTO[] = [];

  for (const row of rows) {
    const isOwner = row.ownerId === userId;
    const other = isOwner ? row.peer : row.owner;
    const dto: ContactDTO = {
      id: row.id,
      userId: other.id,
      user: toDmUserSummary(other),
      status: row.status,
      direction:
        row.status === "accepted"
          ? "accepted"
          : isOwner
            ? "outgoing"
            : "incoming",
      createdAt: row.createdAt.toISOString(),
    };
    if (row.status === "accepted") contacts.push(dto);
    else if (dto.direction === "incoming") incoming.push(dto);
    else outgoing.push(dto);
  }

  return { contacts, incoming, outgoing };
}

export async function sendContactRequest(userId: string, peerId: string): Promise<ContactDTO> {
  if (userId === peerId) throw new BadRequestError("Cannot add yourself");
  await assertNotBlocked(userId, peerId);

  const peer = await prisma.user.findFirst({
    where: { id: peerId, deletedAt: null },
    select: userSelect,
  });
  if (!peer) throw new NotFoundError("User not found");

  const privacy = await loadDmPrivacy(peerId);
  if (!privacy.allowContactRequests) {
    throw new ForbiddenError("This user is not accepting contact requests");
  }

  const existing = await prisma.contactRelationship.findFirst({
    where: {
      OR: [
        { ownerId: userId, peerId },
        { ownerId: peerId, peerId: userId },
      ],
    },
  });
  if (existing?.status === "accepted") {
    throw new ConflictError("Already contacts");
  }
  if (existing?.status === "pending" && existing.ownerId === userId) {
    throw new ConflictError("Request already sent");
  }
  if (existing?.status === "pending" && existing.ownerId === peerId) {
    // Auto-accept reciprocal
    return acceptContactRequest(userId, existing.id);
  }

  const row = await prisma.contactRelationship.create({
    data: { ownerId: userId, peerId, status: "pending" },
  });

  await createNotification({
    userId: peerId,
    type: NOTIFICATION_TYPES.DM_CONTACT_REQUEST,
    actorUserId: userId,
    preview: "sent you a contact request",
    deduplicationKey: `contact-request:${userId}:${peerId}`,
    metadata: { fromUserId: userId },
  });

  const dto: ContactDTO = {
    id: row.id,
    userId: peerId,
    user: toDmUserSummary(peer),
    status: "pending",
    direction: "outgoing",
    createdAt: row.createdAt.toISOString(),
  };
  emitDmContactUpdated(userId, dto);
  emitDmContactUpdated(peerId, { ...dto, direction: "incoming" });
  return dto;
}

export async function acceptContactRequest(
  userId: string,
  requestId: string,
): Promise<ContactDTO> {
  const row = await prisma.contactRelationship.findUnique({
    where: { id: requestId },
    include: { owner: { select: userSelect }, peer: { select: userSelect } },
  });
  if (!row || row.peerId !== userId || row.status !== "pending") {
    throw new NotFoundError("Contact request not found");
  }

  const now = new Date();
  await prisma.$transaction([
    prisma.contactRelationship.update({
      where: { id: requestId },
      data: { status: "accepted", acceptedAt: now },
    }),
    prisma.contactRelationship.upsert({
      where: { ownerId_peerId: { ownerId: userId, peerId: row.ownerId } },
      create: {
        ownerId: userId,
        peerId: row.ownerId,
        status: "accepted",
        acceptedAt: now,
      },
      update: { status: "accepted", acceptedAt: now },
    }),
  ]);

  const dto: ContactDTO = {
    id: row.id,
    userId: row.ownerId,
    user: toDmUserSummary(row.owner),
    status: "accepted",
    direction: "accepted",
    createdAt: row.createdAt.toISOString(),
  };
  emitDmContactUpdated(userId, dto);
  emitDmContactUpdated(row.ownerId, {
    ...dto,
    userId: userId,
    user: toDmUserSummary(row.peer),
  });
  return dto;
}

export async function declineContactRequest(userId: string, requestId: string): Promise<void> {
  const row = await prisma.contactRelationship.findUnique({ where: { id: requestId } });
  if (!row || row.peerId !== userId) throw new NotFoundError("Contact request not found");
  await prisma.contactRelationship.update({
    where: { id: requestId },
    data: { status: "declined" },
  });
}

export async function cancelContactRequest(userId: string, requestId: string): Promise<void> {
  const row = await prisma.contactRelationship.findUnique({ where: { id: requestId } });
  if (!row || row.ownerId !== userId || row.status !== "pending") {
    throw new NotFoundError("Contact request not found");
  }
  await prisma.contactRelationship.delete({ where: { id: requestId } });
}

export async function removeContact(userId: string, peerId: string): Promise<void> {
  await prisma.contactRelationship.deleteMany({
    where: {
      OR: [
        { ownerId: userId, peerId },
        { ownerId: peerId, peerId: userId },
      ],
    },
  });
}
