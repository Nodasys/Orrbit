import { createHash } from "node:crypto";
import type {
  LocalIndexMessage,
  LocalSearchHit,
  LocalSearchQuery,
} from "../preload/bridge-types.js";

/** Limits on what the renderer may hand over in one call. The helper checks again. */
export const LOCAL_CORE_LIMITS = {
  BATCH_MAX: 500,
  BODY_MAX: 8_000,
  NAME_MAX: 100,
  QUERY_MAX: 200,
  RESULTS_MAX: 100,
} as const;

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const SCOPES = new Set(["channel", "dm", "thread"]);

/** One index file per instance and account, named so it says nothing about either. */
export function localIndexFileName(instanceOrigin: string, userId: string): string | null {
  if (!ID.test(userId)) return null;
  let origin: string;
  try {
    origin = new URL(instanceOrigin).origin;
  } catch {
    return null;
  }
  const digest = createHash("sha256").update(`orrbit-local-core:${origin}|${userId}`).digest("hex");
  return `index-${digest.slice(0, 32)}.bin`;
}

export function sanitizeIndexBatch(value: unknown): LocalIndexMessage[] {
  if (!Array.isArray(value)) return [];
  const out: LocalIndexMessage[] = [];
  for (const item of value.slice(0, LOCAL_CORE_LIMITS.BATCH_MAX)) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    if (typeof entry.id !== "string" || !ID.test(entry.id)) continue;
    if (typeof entry.scope !== "string" || !SCOPES.has(entry.scope)) continue;
    if (typeof entry.scopeId !== "string" || !ID.test(entry.scopeId)) continue;
    if (typeof entry.body !== "string" || !entry.body.trim()) continue;
    if (typeof entry.createdAt !== "number" || !Number.isFinite(entry.createdAt)) continue;
    out.push({
      id: entry.id,
      scope: entry.scope as LocalIndexMessage["scope"],
      scopeId: entry.scopeId,
      workspaceId:
        typeof entry.workspaceId === "string" && ID.test(entry.workspaceId)
          ? entry.workspaceId
          : null,
      authorId:
        typeof entry.authorId === "string" && ID.test(entry.authorId) ? entry.authorId : null,
      authorName:
        typeof entry.authorName === "string"
          ? entry.authorName.slice(0, LOCAL_CORE_LIMITS.NAME_MAX)
          : "",
      createdAt: Math.round(entry.createdAt),
      body: entry.body.slice(0, LOCAL_CORE_LIMITS.BODY_MAX),
    });
  }
  return out;
}

export function sanitizeIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, LOCAL_CORE_LIMITS.BATCH_MAX)
    .filter((id): id is string => typeof id === "string" && ID.test(id));
}

export function sanitizeQuery(value: unknown): LocalSearchQuery | null {
  if (!value || typeof value !== "object") return null;
  const entry = value as Record<string, unknown>;
  if (typeof entry.q !== "string") return null;
  const q = entry.q.trim().slice(0, LOCAL_CORE_LIMITS.QUERY_MAX);
  if (q.length < 2) return null;
  const optionalId = (field: unknown) =>
    typeof field === "string" && ID.test(field) ? field : undefined;
  return {
    q,
    scope:
      typeof entry.scope === "string" && SCOPES.has(entry.scope)
        ? (entry.scope as LocalSearchQuery["scope"])
        : undefined,
    scopeId: optionalId(entry.scopeId),
    workspaceId: optionalId(entry.workspaceId),
    limit:
      typeof entry.limit === "number" && Number.isFinite(entry.limit)
        ? Math.min(LOCAL_CORE_LIMITS.RESULTS_MAX, Math.max(1, Math.round(entry.limit)))
        : 20,
  };
}

/** The helper's answer → hits the renderer can trust the shape of. */
export function parseHits(value: unknown): LocalSearchHit[] {
  if (!Array.isArray(value)) return [];
  const hits: LocalSearchHit[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const hit = item as Record<string, unknown>;
    if (typeof hit.id !== "string" || typeof hit.scopeId !== "string") continue;
    if (typeof hit.scope !== "string" || !SCOPES.has(hit.scope)) continue;
    hits.push({
      id: hit.id,
      scope: hit.scope as LocalSearchHit["scope"],
      scopeId: hit.scopeId,
      workspaceId: typeof hit.workspaceId === "string" ? hit.workspaceId : null,
      authorId: typeof hit.authorId === "string" ? hit.authorId : null,
      authorName: typeof hit.authorName === "string" ? hit.authorName : "",
      createdAt: typeof hit.createdAt === "number" ? hit.createdAt : 0,
      snippet: typeof hit.snippet === "string" ? hit.snippet : "",
    });
  }
  return hits;
}
