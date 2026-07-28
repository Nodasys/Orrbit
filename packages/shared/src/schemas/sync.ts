import { z } from "zod";

export const syncScopeKindSchema = z.enum(["workspace", "user"]);
export const syncScopeParamsSchema = z.object({
  scopeKind: syncScopeKindSchema,
  scopeId: z.string().uuid(),
});
export const syncEventsQuerySchema = z.object({
  after: z.coerce.bigint().nonnegative().default(0n),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});
export const confirmSyncCursorSchema = z.object({
  scopeKind: syncScopeKindSchema,
  scopeId: z.string().uuid(),
  deviceId: z.string().trim().min(8).max(128),
  sequence: z.coerce.bigint().nonnegative(),
});

export type SyncScopeKind = z.infer<typeof syncScopeKindSchema>;

export interface SyncEventDTO {
  id: string;
  scopeKind: SyncScopeKind;
  scopeId: string;
  sequence: string;
  type: string;
  workspaceId: string | null;
  conversationId: string | null;
  entityType: string;
  entityId: string;
  entityVersion: number | null;
  actorId: string | null;
  payload: Record<string, unknown>;
  schemaVersion: number;
  createdAt: string;
}

export interface SyncScopeDTO {
  kind: SyncScopeKind;
  scopeId: string;
  cursor: string;
}
