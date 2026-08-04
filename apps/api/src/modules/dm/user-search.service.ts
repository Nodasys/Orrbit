import {
  DM_LIMITS,
  type DmPrivacyAudience,
  directParticipantKey,
  type GlobalUserSearchPageDTO,
  type GlobalUserSearchQuery,
  type ProfileRelationshipState,
} from "@orrbit/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { audienceAllowsContext, parseDmPrivacy } from "./privacy.resolver.js";
import * as redisPresence from "../../websocket/presence.js";

export function searchMatchRank(
  query: string,
  username: string,
  displayName: string | null,
): number {
  const normalized = query.toLocaleLowerCase();
  const normalizedUsername = username.toLocaleLowerCase();
  if (normalizedUsername === normalized) return 0;
  if (normalizedUsername.startsWith(normalized)) return 1;
  if (normalizedUsername.includes(normalized)) return 2;
  if (displayName?.toLocaleLowerCase().includes(normalized)) return 3;
  return 4;
}

export function relationshipForSearch(input: {
  viewerId: string;
  ownerId?: string;
  status?: "pending" | "accepted" | "declined";
  blockedByViewer: boolean;
  messagingAllowed: boolean;
}): ProfileRelationshipState {
  if (input.blockedByViewer) return "blocked_by_me";
  if (input.status === "accepted") return "contact";
  if (input.status === "pending") {
    return input.ownerId === input.viewerId ? "outgoing_request" : "incoming_request";
  }
  return input.messagingAllowed ? "none" : "messaging_restricted";
}

export async function searchUsers(
  viewerId: string,
  query: GlobalUserSearchQuery,
): Promise<GlobalUserSearchPageDTO> {
  const normalizedQuery = query.q.toLocaleLowerCase();
  const containsQuery = `%${normalizedQuery}%`;
  const prefixQuery = `${normalizedQuery}%`;
  const candidateQuery = prisma.$queryRaw<
    Array<{
      id: string;
      username: string;
      usernameNormalized: string;
      displayName: string | null;
      avatarUrl: string | null;
      presenceStatus: string;
      customStatus: string | null;
      preferences: Prisma.JsonValue | null;
    }>
  >(Prisma.sql`
    SELECT
      u."id",
      u."username",
      u."usernameNormalized",
      u."displayName",
      u."avatarUrl",
      u."presenceStatus"::text AS "presenceStatus",
      u."customStatus",
      p."preferences"
    FROM "User" u
    LEFT JOIN "UserPreference" p ON p."userId" = u."id"
    WHERE
      u."id" <> ${viewerId}::uuid
      AND u."accountState" = 'active'
      AND u."deletedAt" IS NULL
      AND u."disabledAt" IS NULL
      AND (
        u."usernameNormalized" LIKE ${containsQuery}
        OR LOWER(COALESCE(u."displayName", '')) LIKE ${containsQuery}
      )
    ORDER BY
      CASE
        WHEN u."usernameNormalized" = ${normalizedQuery} THEN 0
        WHEN u."usernameNormalized" LIKE ${prefixQuery} THEN 1
        WHEN u."usernameNormalized" LIKE ${containsQuery} THEN 2
        ELSE 3
      END,
      u."usernameNormalized",
      u."id"
    LIMIT ${DM_LIMITS.USER_SEARCH_MAX_RESULTS}
  `);
  const [candidates, viewerPreference] = await Promise.all([
    candidateQuery,
    prisma.userPreference.findUnique({
      where: { userId: viewerId },
      select: { preferences: true },
    }),
  ]);
  if (candidates.length === 0) return { users: [], nextCursor: null };
  const viewerPrivacy = parseDmPrivacy(viewerPreference?.preferences);

  const candidateIds = candidates.map((candidate) => candidate.id);
  const viewerMemberships = await prisma.workspaceMember.findMany({
    where: { userId: viewerId, workspace: { deletedAt: null } },
    select: { workspaceId: true },
    take: 200,
  });
  const workspaceIds = viewerMemberships.map((membership) => membership.workspaceId);
  const [relationships, blocks, mutualCounts, conversations] = await Promise.all([
    prisma.contactRelationship.findMany({
      where: { pairKey: { in: candidateIds.map((id) => directParticipantKey(viewerId, id)) } },
      select: { pairKey: true, ownerId: true, status: true },
    }),
    prisma.userBlock.findMany({
      where: {
        OR: [
          { blockerId: viewerId, blockedId: { in: candidateIds } },
          { blockerId: { in: candidateIds }, blockedId: viewerId },
        ],
      },
      select: { blockerId: true, blockedId: true },
    }),
    workspaceIds.length === 0
      ? Promise.resolve([])
      : prisma.workspaceMember.groupBy({
          by: ["userId"],
          where: { userId: { in: candidateIds }, workspaceId: { in: workspaceIds } },
          _count: { workspaceId: true },
        }),
    prisma.dmConversation.findMany({
      where: {
        participantKey: {
          in: candidateIds.map((id) => directParticipantKey(viewerId, id)),
        },
      },
      select: { participantKey: true },
    }),
  ]);

  const relationshipByPair = new Map(relationships.map((row) => [row.pairKey, row]));
  const mutualByUser = new Map(mutualCounts.map((row) => [row.userId, row._count.workspaceId]));
  const existingConversations = new Set(conversations.flatMap((row) => row.participantKey ?? []));
  const blockedByViewer = new Set(
    blocks.filter((row) => row.blockerId === viewerId).map((row) => row.blockedId),
  );
  const blockedViewer = new Set(
    blocks.filter((row) => row.blockedId === viewerId).map((row) => row.blockerId),
  );

  const displayStatuses = await redisPresence.getDisplayStatuses(candidates.map((c) => c.id));

  const visible = candidates.flatMap((candidate) => {
    if (blockedViewer.has(candidate.id)) return [];

    const pairKey = directParticipantKey(viewerId, candidate.id);
    const edge = relationshipByPair.get(pairKey);
    const isContact = edge?.status === "accepted";
    const sharedWorkspaceCount = mutualByUser.get(candidate.id) ?? 0;
    const context = {
      isContact,
      sharesWorkspace: sharedWorkspaceCount > 0,
    };
    const privacy = parseDmPrivacy(candidate.preferences);
    const mutualWorkspaceCount =
      viewerPrivacy.showSharedWorkspaces && privacy.showSharedWorkspaces ? sharedWorkspaceCount : 0;
    const usernameMatches = candidate.usernameNormalized.includes(normalizedQuery);
    const displayNameMatches =
      candidate.displayName?.toLocaleLowerCase().includes(normalizedQuery) ?? false;
    if (
      !(
        (usernameMatches && audienceAllowsContext(privacy.whoCanFindByUsername, context)) ||
        (displayNameMatches && audienceAllowsContext(privacy.whoCanFindByDisplayName, context))
      )
    ) {
      return [];
    }

    const messageAudienceAllows = audienceAllowsContext(privacy.whoCanMessageRequest, context);
    const messagingAllowed =
      !blockedByViewer.has(candidate.id) &&
      (isContact || (messageAudienceAllows && privacy.whoCanMessageRequest !== "contacts"));
    const relationship = relationshipForSearch({
      viewerId,
      ownerId: edge?.ownerId,
      status: edge?.status,
      blockedByViewer: blockedByViewer.has(candidate.id),
      messagingAllowed,
    });
    const canSeePresence = audienceAllowsContext(
      privacy.whoCanSeeOnlineStatus as DmPrivacyAudience,
      context,
    );

    return [
      {
        rank: searchMatchRank(query.q, candidate.username, candidate.displayName),
        relationshipPriority: edge ? 0 : 1,
        sharedPriority: mutualWorkspaceCount > 0 ? 0 : 1,
        usernameNormalized: candidate.usernameNormalized,
        result: {
          id: candidate.id,
          username: candidate.username,
          displayName: candidate.displayName ?? candidate.username,
          avatarUrl: candidate.avatarUrl,
          presence: canSeePresence ? displayStatuses[candidate.id] ?? "offline" : null,
          customStatus: canSeePresence ? candidate.customStatus : null,
          mutualWorkspaceCount,
          relationship,
          canSendContactRequest:
            !edge &&
            !blockedByViewer.has(candidate.id) &&
            audienceAllowsContext(privacy.whoCanSendContactRequest, context),
          canSendMessageRequest: !isContact && messagingAllowed,
          canOpenConversation:
            isContact || (messagingAllowed && existingConversations.has(pairKey)),
        },
      },
    ];
  });

  visible.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.sharedPriority - b.sharedPriority ||
      a.relationshipPriority - b.relationshipPriority ||
      a.usernameNormalized.localeCompare(b.usernameNormalized) ||
      a.result.id.localeCompare(b.result.id),
  );

  const cursorIndex = query.cursor
    ? visible.findIndex((entry) => entry.result.id === query.cursor)
    : -1;
  const start = cursorIndex >= 0 ? cursorIndex + 1 : 0;
  const page = visible.slice(start, start + query.limit);
  return {
    users: page.map((entry) => entry.result),
    nextCursor: start + query.limit < visible.length ? (page.at(-1)?.result.id ?? null) : null,
  };
}
