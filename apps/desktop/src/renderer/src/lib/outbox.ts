import { MEDIA_LIMITS, type DmMessageDTO, type MessageDTO } from "@orrbit/shared";
import type { OfflineOutboxRecord } from "../../../preload/bridge-types.js";
import { api, ApiError } from "./api.js";
import { computeBackoffDelayMs } from "./connection-backoff.js";
import { connectionManager } from "./connection-manager.js";
import { isPermanentOutboxError, nextOutboxBatch } from "./outbox-core.js";

export type OutboxEvent =
  | { type: "hydrated"; records: OfflineOutboxRecord[] }
  | { type: "changed"; record: OfflineOutboxRecord }
  | {
      type: "sent";
      record: OfflineOutboxRecord;
      message: MessageDTO | DmMessageDTO;
    }
  | { type: "removed"; record: OfflineOutboxRecord };

type Listener = (event: OutboxEvent) => void;

class Outbox {
  private accountId: string | null = null;
  private records = new Map<string, OfflineOutboxRecord>();
  private listeners = new Set<Listener>();
  private flushing = false;
  private timer: number | null = null;
  private hydration: Promise<void> | null = null;
  private lastAcknowledgedAt: string | null = null;

  getMetrics() {
    const records = [...this.records.values()];
    const active = records.filter((record) => record.state !== "cancelled");
    return {
      queued: active.filter((record) => record.state === "queued").length,
      sending: active.filter((record) => record.state === "sending").length,
      failed: active.filter((record) => record.state === "failed").length,
      oldestQueuedAt:
        active
          .filter((record) => record.state === "queued")
          .map((record) => record.createdAt)
          .sort()[0] ?? null,
      pendingAttachments: active.reduce(
        (count, record) => count + (record.payload.localAttachmentIds?.length ?? 0),
        0,
      ),
      processorActive: this.flushing,
      lastAcknowledgedAt: this.lastAcknowledgedAt,
    };
  }

  async retryAllFailed(): Promise<number> {
    const failed = [...this.records.values()].filter((record) => record.state === "failed");
    for (const record of failed) await this.retry(record.clientMessageId);
    return failed.length;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  hasPending(kind: OfflineOutboxRecord["kind"], targetId: string): boolean {
    return [...this.records.values()].some(
      (record) =>
        record.kind === kind &&
        record.targetId === targetId &&
        record.state !== "cancelled",
    );
  }

  async hydrate(accountId: string): Promise<void> {
    if (this.accountId === accountId) return this.hydration ?? undefined;
    this.accountId = accountId;
    this.hydration = window.orrbit.offline.load(accountId).then((stored) => {
      if (this.accountId !== accountId) return;
      this.records = new Map(
        stored.outbox.map((record) => [
          record.clientMessageId,
          record.state === "sending"
            ? { ...record, state: "queued" as const }
            : record,
        ]),
      );
      this.emit({ type: "hydrated", records: [...this.records.values()] });
      void this.flush();
    });
    try {
      await this.hydration;
    } finally {
      this.hydration = null;
    }
  }

  reset(): void {
    this.accountId = null;
    this.records.clear();
    this.hydration = null;
    this.flushing = false;
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
    this.lastAcknowledgedAt = null;
  }

  async enqueue(
    input: Omit<
      OfflineOutboxRecord,
      "accountId" | "state" | "retryCount" | "nextRetryAt" | "lastErrorCode" | "updatedAt"
    >,
  ): Promise<OfflineOutboxRecord> {
    if (this.hydration) await this.hydration;
    if (!this.accountId) throw new Error("Outbox is not initialized");
    const record: OfflineOutboxRecord = {
      ...input,
      accountId: this.accountId,
      state: "queued",
      retryCount: 0,
      nextRetryAt: null,
      lastErrorCode: null,
      updatedAt: input.createdAt,
    };
    await window.orrbit.offline.putOutbox(record);
    this.records.set(record.clientMessageId, record);
    this.emit({ type: "changed", record });
    void this.flush();
    return record;
  }

  async cancel(clientMessageId: string): Promise<void> {
    const record = this.records.get(clientMessageId);
    if (!record || record.state === "sending" || !this.accountId) return;
    const cancelled = {
      ...record,
      state: "cancelled" as const,
      updatedAt: new Date().toISOString(),
    };
    this.records.set(clientMessageId, cancelled);
    await window.orrbit.offline.deleteOutbox(
      cancelled.accountId,
      cancelled.clientMessageId,
    );
    await Promise.all(
      (cancelled.payload.localAttachmentIds ?? []).map((id) =>
        window.orrbit.offline.deleteFile(cancelled.accountId, id),
      ),
    );
    this.records.delete(clientMessageId);
    this.emit({ type: "changed", record: cancelled });
  }

  async edit(clientMessageId: string, content: string): Promise<void> {
    const record = this.records.get(clientMessageId);
    if (!record || record.state === "sending") return;
    const edited = {
      ...record,
      payload: { ...record.payload, content: content.trim() },
      state: "queued" as const,
      retryCount: 0,
      nextRetryAt: null,
      lastErrorCode: null,
      updatedAt: new Date().toISOString(),
    };
    await window.orrbit.offline.putOutbox(edited);
    this.records.set(clientMessageId, edited);
    this.emit({ type: "changed", record: edited });
    void this.flush();
  }

  async retry(clientMessageId: string): Promise<void> {
    const record = this.records.get(clientMessageId);
    if (!record || record.state === "sending") return;
    const retried = {
      ...record,
      state: "queued" as const,
      retryCount: 0,
      nextRetryAt: null,
      lastErrorCode: null,
      updatedAt: new Date().toISOString(),
    };
    await window.orrbit.offline.putOutbox(retried);
    this.records.set(clientMessageId, retried);
    this.emit({ type: "changed", record: retried });
    void this.flush();
  }

  async flush(): Promise<void> {
    const connection = connectionManager.getState();
    if (
      this.flushing ||
      !this.accountId ||
      !connection.sessionValid ||
      !connection.apiReachable ||
      connection.phase === "offline"
    ) {
      return;
    }
    const batch = nextOutboxBatch([...this.records.values()]);
    if (batch.length === 0) {
      this.scheduleNext();
      return;
    }
    this.flushing = true;
    try {
      await Promise.all(batch.map((record) => this.send(record)));
    } finally {
      this.flushing = false;
    }
    if (nextOutboxBatch([...this.records.values()]).length > 0) {
      void this.flush();
    } else {
      this.scheduleNext();
    }
  }

  private async send(record: OfflineOutboxRecord): Promise<void> {
    let sending = {
      ...record,
      state: "sending" as const,
      updatedAt: new Date().toISOString(),
    };
    this.records.set(record.clientMessageId, sending);
    await window.orrbit.offline.putOutbox(sending);
    this.emit({ type: "changed", record: sending });
    try {
      const localAttachmentIds = sending.payload.localAttachmentIds ?? [];
      if (localAttachmentIds.length > 0) {
        const attachmentIds = [...(sending.payload.attachmentIds ?? [])];
        for (const id of localAttachmentIds) {
          const source = await window.orrbit.offline.readFile(sending.accountId, id);
          const bytes = new Uint8Array(source.data.byteLength);
          bytes.set(source.data);
          const file = new File([bytes.buffer], source.name, {
            type: source.type || "application/octet-stream",
          });
          const session = await api.createMediaUploadSession({
            ...(sending.kind === "channel"
              ? { channelId: sending.targetId }
              : { dmConversationId: sending.targetId }),
            filename: source.name,
            mimeType: source.type || undefined,
            sizeBytes: source.size,
            idempotencyKey: `offline-${id}`,
            chunked: source.size > MEDIA_LIMITS.MAX_CHUNK_SIZE_BYTES,
          });
          const completed =
            session.attachment ??
            (await api.uploadMediaFile(session.id, file, undefined, undefined, session)).attachment;
          if (!completed) throw new Error("Deferred attachment upload did not complete");
          if (!["ready", "queued", "processing"].includes(completed.status)) {
            throw new Error(completed.processingError ?? "Deferred attachment is unavailable");
          }
          attachmentIds.push(completed.id);
        }
        sending = {
          ...sending,
          payload: {
            ...sending.payload,
            attachmentIds,
            localAttachmentIds: [],
          },
          updatedAt: new Date().toISOString(),
        };
        this.records.set(sending.clientMessageId, sending);
        await window.orrbit.offline.putOutbox(sending);
        await Promise.all(
          localAttachmentIds.map((id) =>
            window.orrbit.offline.deleteFile(sending.accountId, id),
          ),
        );
      }
      const payload = {
        ...sending.payload,
        clientMessageId: sending.clientMessageId,
      };
      delete payload.localAttachmentIds;
      const message =
        sending.kind === "channel"
          ? await api.createMessage(sending.targetId, payload)
          : await api.createDmMessage(sending.targetId, payload);
      if (this.accountId !== sending.accountId) return;
      await window.orrbit.offline.deleteOutbox(
        sending.accountId,
        sending.clientMessageId,
      );
      this.records.delete(sending.clientMessageId);
      this.lastAcknowledgedAt = new Date().toISOString();
      await Promise.all(
        localAttachmentIds.map((id) =>
          window.orrbit.offline.deleteFile(sending.accountId, id),
        ),
      );
      this.emit({ type: "sent", record: sending, message });
    } catch (error) {
      if (this.accountId !== sending.accountId) return;
      const permanent = isPermanentOutboxError(error);
      const retryCount = sending.retryCount + 1;
      const exhausted = retryCount >= 8;
      const delay = computeBackoffDelayMs(Math.min(retryCount, 6));
      const failed: OfflineOutboxRecord = {
        ...sending,
        state: permanent || exhausted ? "failed" : "queued",
        retryCount,
        nextRetryAt:
          permanent || exhausted
            ? null
            : new Date(Date.now() + delay).toISOString(),
        lastErrorCode:
          error instanceof ApiError
            ? error.code
            : error instanceof Error
              ? error.message.includes("MISSING_ATTACHMENT")
                ? "MISSING_ATTACHMENT"
                : error.name
              : "NETWORK_ERROR",
        updatedAt: new Date().toISOString(),
      };
      await window.orrbit.offline.putOutbox(failed);
      this.records.set(failed.clientMessageId, failed);
      this.emit({ type: "changed", record: failed });
    }
  }

  private scheduleNext(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    const next = [...this.records.values()]
      .filter((record) => record.state === "queued" && record.nextRetryAt)
      .map((record) => Date.parse(record.nextRetryAt!))
      .sort((a, b) => a - b)[0];
    if (next === undefined) {
      this.timer = null;
      return;
    }
    this.timer = window.setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, Math.max(0, next - Date.now()));
  }

  private emit(event: OutboxEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}

export const outbox = new Outbox();
