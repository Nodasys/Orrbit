export const OFFLINE_STORE_VERSION = 1;
export const OFFLINE_ACCOUNT_LIMIT = 8;
export const OFFLINE_DRAFT_LIMIT = 250;
export const OFFLINE_OUTBOX_LIMIT = 500;
export const OFFLINE_CACHE_LIMIT = 80;
export const OFFLINE_CACHE_MESSAGE_LIMIT = 200;
export const OFFLINE_ATTACHMENT_LIMIT = 50;
export const OFFLINE_ACCOUNT_BYTES = 5 * 1024 * 1024;
export const OFFLINE_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1_000;

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CLIENT_ID = /^temp-[0-9a-f-]{36}$/i;

export interface OfflineDraftRecord {
  key: string;
  accountId: string;
  kind: "channel" | "dm" | "conversation";
  targetId: string;
  workspaceId?: string | null;
  threadId?: string | null;
  content: string;
  replyToMessageId?: string | null;
  mentionedUserIds?: string[];
  mentionedChannelIds?: string[];
  quotedMessageIds?: string[];
  attachmentPlaceholders?: Array<{
    id: string;
    name: string;
    size: number;
    type: string;
    missing?: boolean;
  }>;
  scheduledFor?: string | null;
  scheduleTimezone?: string | null;
  updatedAt: string;
}

export interface OfflineOutboxRecord {
  accountId: string;
  clientMessageId: string;
  kind: "channel" | "dm";
  targetId: string;
  workspaceId?: string | null;
  payload: {
    content: string;
    parentId?: string | null;
    replyToMessageId?: string | null;
    mentionedUserIds?: string[];
    mentionedChannelIds?: string[];
    quotedMessageIds?: string[];
    attachmentIds?: string[];
    localAttachmentIds?: string[];
    attachmentSpoilers?: boolean[];
    captions?: Array<string | null>;
    temporary?: {
      kind: "view_once" | "expire_after_duration" | "expire_after_first_view";
      durationSec?: number;
    };
  };
  state: "queued" | "sending" | "failed" | "cancelled";
  retryCount: number;
  nextRetryAt: string | null;
  lastErrorCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OfflineCacheRecord {
  key: string;
  accountId: string;
  kind: "channel" | "dm";
  targetId: string;
  workspaceId?: string | null;
  updatedAt: string;
  messages: unknown[];
}

export interface OfflineAttachmentRecord {
  id: string;
  accountId: string;
  name: string;
  size: number;
  type: string;
  sourcePath: string;
  createdAt: string;
}

export interface OfflineAccountState {
  drafts: OfflineDraftRecord[];
  outbox: OfflineOutboxRecord[];
  cache: OfflineCacheRecord[];
  attachments: OfflineAttachmentRecord[];
}

export interface OfflineStoreState {
  version: number;
  accounts: Record<string, OfflineAccountState>;
}

export const emptyOfflineAccount = (): OfflineAccountState => ({
  drafts: [],
  outbox: [],
  cache: [],
  attachments: [],
});

export const emptyOfflineStore = (): OfflineStoreState => ({
  version: OFFLINE_STORE_VERSION,
  accounts: {},
});

function isId(value: unknown): value is string {
  return typeof value === "string" && ID.test(value);
}

function isAccountId(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 600) return false;
  const separator = value.lastIndexOf("|");
  return (
    separator > 0 &&
    /^[A-Za-z0-9_.!~*'()%:-]+$/.test(value.slice(0, separator)) &&
    ID.test(value.slice(separator + 1))
  );
}

function isIso(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function stringArray(value: unknown, max = 100): value is string[] {
  return (
    value === undefined ||
    (Array.isArray(value) &&
      value.length <= max &&
      value.every((item) => typeof item === "string" && item.length <= 200))
  );
}

export function validateAccountId(value: unknown): asserts value is string {
  if (!isAccountId(value)) throw new Error("Invalid offline account id");
}

export function validateDraft(value: unknown): asserts value is OfflineDraftRecord {
  const item = value as Partial<OfflineDraftRecord> | null;
  if (
    !item ||
    !isAccountId(item.accountId) ||
    typeof item.key !== "string" ||
    item.key.length < 1 ||
    item.key.length > 300 ||
    !["channel", "dm", "conversation"].includes(String(item.kind)) ||
    !isId(item.targetId) ||
    (item.workspaceId != null && !isId(item.workspaceId)) ||
    (item.threadId != null && !isId(item.threadId)) ||
    typeof item.content !== "string" ||
    item.content.length > 20_000 ||
    (item.replyToMessageId != null && !isId(item.replyToMessageId)) ||
    !stringArray(item.mentionedUserIds) ||
    !stringArray(item.mentionedChannelIds) ||
    !stringArray(item.quotedMessageIds) ||
    (item.scheduledFor != null && !isIso(item.scheduledFor)) ||
    (item.scheduleTimezone != null &&
      (typeof item.scheduleTimezone !== "string" ||
        item.scheduleTimezone.length > 100)) ||
    !isIso(item.updatedAt)
  ) {
    throw new Error("Invalid offline draft");
  }
  if (
    item.attachmentPlaceholders !== undefined &&
    (!Array.isArray(item.attachmentPlaceholders) ||
      item.attachmentPlaceholders.length > 10 ||
      item.attachmentPlaceholders.some(
        (file) =>
          !file ||
          typeof file.id !== "string" ||
          file.id.length > 200 ||
          typeof file.name !== "string" ||
          file.name.length > 255 ||
          typeof file.type !== "string" ||
          file.type.length > 200 ||
          typeof file.size !== "number" ||
          !Number.isFinite(file.size) ||
          file.size < 0,
      ))
  ) {
    throw new Error("Invalid offline draft attachments");
  }
}

export function validateOutbox(value: unknown): asserts value is OfflineOutboxRecord {
  const item = value as Partial<OfflineOutboxRecord> | null;
  const payload = item?.payload;
  if (
    !item ||
    !isAccountId(item.accountId) ||
    typeof item.clientMessageId !== "string" ||
    !CLIENT_ID.test(item.clientMessageId) ||
    !["channel", "dm"].includes(String(item.kind)) ||
    !isId(item.targetId) ||
    (item.workspaceId != null && !isId(item.workspaceId)) ||
    !payload ||
    typeof payload.content !== "string" ||
    payload.content.length > 20_000 ||
    (payload.parentId != null && !isId(payload.parentId)) ||
    (payload.replyToMessageId != null && !isId(payload.replyToMessageId)) ||
    !stringArray(payload.mentionedUserIds) ||
    !stringArray(payload.mentionedChannelIds) ||
    !stringArray(payload.quotedMessageIds) ||
    !stringArray(payload.attachmentIds, 10) ||
    !stringArray(payload.localAttachmentIds, 10) ||
    (payload.attachmentSpoilers !== undefined &&
      (!Array.isArray(payload.attachmentSpoilers) ||
        payload.attachmentSpoilers.length > 10 ||
        payload.attachmentSpoilers.some((item) => typeof item !== "boolean"))) ||
    (payload.captions !== undefined &&
      (!Array.isArray(payload.captions) ||
        payload.captions.length > 10 ||
        payload.captions.some(
          (item) =>
            item !== null && (typeof item !== "string" || item.length > 500),
        ))) ||
    (payload.temporary !== undefined &&
      (!payload.temporary ||
        ![
          "view_once",
          "expire_after_duration",
          "expire_after_first_view",
        ].includes(payload.temporary.kind) ||
        (payload.temporary.durationSec !== undefined &&
          (!Number.isInteger(payload.temporary.durationSec) ||
            payload.temporary.durationSec <= 0)))) ||
    !["queued", "sending", "failed", "cancelled"].includes(String(item.state)) ||
    typeof item.retryCount !== "number" ||
    !Number.isInteger(item.retryCount) ||
    item.retryCount < 0 ||
    item.retryCount > 100 ||
    (item.nextRetryAt != null && !isIso(item.nextRetryAt)) ||
    (item.lastErrorCode != null &&
      (typeof item.lastErrorCode !== "string" || item.lastErrorCode.length > 100)) ||
    !isIso(item.createdAt) ||
    !isIso(item.updatedAt)
  ) {
    throw new Error("Invalid offline outbox record");
  }
  if (Buffer.byteLength(JSON.stringify(item), "utf8") > 128 * 1024) {
    throw new Error("Offline outbox record is too large");
  }
}

export function validateCache(value: unknown): asserts value is OfflineCacheRecord {
  const item = value as Partial<OfflineCacheRecord> | null;
  if (
    !item ||
    !isAccountId(item.accountId) ||
    typeof item.key !== "string" ||
    item.key.length < 1 ||
    item.key.length > 300 ||
    !["channel", "dm"].includes(String(item.kind)) ||
    !isId(item.targetId) ||
    (item.workspaceId != null && !isId(item.workspaceId)) ||
    !isIso(item.updatedAt) ||
    !Array.isArray(item.messages) ||
    item.messages.length > OFFLINE_CACHE_MESSAGE_LIMIT ||
    Buffer.byteLength(JSON.stringify(item), "utf8") > 1024 * 1024
  ) {
    throw new Error("Invalid offline cache");
  }
}

export function validateAttachment(
  value: unknown,
): asserts value is OfflineAttachmentRecord {
  const item = value as Partial<OfflineAttachmentRecord> | null;
  if (
    !item ||
    !isAccountId(item.accountId) ||
    typeof item.id !== "string" ||
    !CLIENT_ID.test(`temp-${item.id}`) ||
    typeof item.name !== "string" ||
    !item.name ||
    item.name.length > 255 ||
    typeof item.type !== "string" ||
    item.type.length > 200 ||
    typeof item.size !== "number" ||
    !Number.isSafeInteger(item.size) ||
    item.size < 0 ||
    item.size > 1024 * 1024 * 1024 ||
    typeof item.sourcePath !== "string" ||
    !item.sourcePath ||
    item.sourcePath.length > 32_000 ||
    !isIso(item.createdAt)
  ) {
    throw new Error("Invalid deferred attachment");
  }
}

export function recoverOfflineStore(value: unknown): OfflineStoreState {
  const candidate = value as Partial<OfflineStoreState> | null;
  if (!candidate || candidate.version !== OFFLINE_STORE_VERSION || !candidate.accounts) {
    return emptyOfflineStore();
  }
  const result = emptyOfflineStore();
  for (const [accountId, account] of Object.entries(candidate.accounts).slice(
    0,
    OFFLINE_ACCOUNT_LIMIT,
  )) {
    try {
      validateAccountId(accountId);
      const raw = account as Partial<OfflineAccountState>;
      const drafts = (raw.drafts ?? []).filter((item) => {
        try {
          validateDraft(item);
          return item.accountId === accountId;
        } catch {
          return false;
        }
      });
      const outbox = (raw.outbox ?? []).filter((item) => {
        try {
          validateOutbox(item);
          return item.accountId === accountId;
        } catch {
          return false;
        }
      });
      const cache = (raw.cache ?? []).filter((item) => {
        try {
          validateCache(item);
          return (
            item.accountId === accountId &&
            Date.parse(item.updatedAt) >= Date.now() - OFFLINE_CACHE_TTL_MS
          );
        } catch {
          return false;
        }
      });
      const attachments = (raw.attachments ?? []).filter((item) => {
        try {
          validateAttachment(item);
          return item.accountId === accountId;
        } catch {
          return false;
        }
      });
      result.accounts[accountId] = {
        drafts: drafts.slice(-OFFLINE_DRAFT_LIMIT),
        outbox: outbox.slice(-OFFLINE_OUTBOX_LIMIT),
        cache: cache
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
          .slice(0, OFFLINE_CACHE_LIMIT),
        attachments: attachments.slice(-OFFLINE_ATTACHMENT_LIMIT),
      };
    } catch {
      // Corrupt accounts are isolated instead of invalidating other accounts.
    }
  }
  return result;
}

export function clearOfflineAccount(
  state: OfflineStoreState,
  accountId: string,
): OfflineStoreState {
  validateAccountId(accountId);
  const accounts = { ...state.accounts };
  delete accounts[accountId];
  return { ...state, accounts };
}
