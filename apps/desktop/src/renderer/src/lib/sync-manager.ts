import { SOCKET_EVENTS, type SyncEventDTO, type SyncScopeDTO } from "@orrbit/shared";
import { ApiError, api } from "./api.js";
import { socketManager } from "./socket.js";
import { classifySyncSequence } from "./sync-core.js";

type Listener = (
  event: SyncEventDTO | { type: "sync.snapshot"; payload: unknown },
) => void | Promise<void>;

class SyncManager {
  private accountId: string | null = null;
  private cursors: Record<string, string> = {};
  private listeners = new Set<Listener>();
  private chains = new Map<string, Promise<void>>();
  private detach: (() => void) | null = null;

  activate(accountId: string): void {
    if (this.accountId === accountId) return;
    this.detach?.();
    this.accountId = accountId;
    this.cursors = this.readCursors(accountId);
    this.detach = socketManager.bindSocket("sync", (socket) => {
      const onEvent = (event: SyncEventDTO) => this.enqueue(event);
      socket.on(SOCKET_EVENTS.SYNC_EVENT, onEvent);
      return () => socket.off(SOCKET_EVENTS.SYNC_EVENT, onEvent);
    });
  }

  reset(): void {
    this.detach?.();
    this.detach = null;
    this.accountId = null;
    this.cursors = {};
    this.chains.clear();
  }

  eraseAccount(accountId: string): void {
    localStorage.removeItem(`orrbit.sync.${accountId}`);
    if (this.accountId === accountId) this.reset();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async recover(): Promise<void> {
    if (!this.accountId) return;
    const { scopes } = await api.listSyncScopes();
    for (const scope of scopes) await this.catchUp(scope);
  }

  private key(scope: Pick<SyncScopeDTO, "kind" | "scopeId">): string {
    return `${scope.kind}:${scope.scopeId}`;
  }

  private enqueue(event: SyncEventDTO): void {
    const key = this.key({ kind: event.scopeKind, scopeId: event.scopeId });
    const chain = (this.chains.get(key) ?? Promise.resolve())
      .then(() => this.receive(event))
      .catch(() => undefined);
    this.chains.set(key, chain);
  }

  private async receive(event: SyncEventDTO): Promise<void> {
    const key = this.key({ kind: event.scopeKind, scopeId: event.scopeId });
    const current = BigInt(this.cursors[key] ?? "0");
    const incoming = BigInt(event.sequence);
    const order = classifySyncSequence(current, incoming);
    if (order === "duplicate") return;
    if (order === "gap") {
      await this.catchUp({ kind: event.scopeKind, scopeId: event.scopeId, cursor: event.sequence });
      return;
    }
    await this.apply(event);
  }

  private async catchUp(scope: SyncScopeDTO): Promise<void> {
    const key = this.key(scope);
    let after = this.cursors[key] ?? "0";
    for (;;) {
      try {
        const page = await api.listSyncEvents(scope.kind, scope.scopeId, after);
        for (const event of page.events) {
          if (BigInt(event.sequence) <= BigInt(this.cursors[key] ?? "0")) continue;
          await this.apply(event);
        }
        if (page.events.length < 500) break;
        const next = this.cursors[key] ?? after;
        if (next === after) break;
        after = next;
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 410) throw error;
        const snapshot = await api.getSyncSnapshot(scope.kind, scope.scopeId);
        for (const listener of this.listeners) {
          await listener({ type: "sync.snapshot", payload: snapshot });
        }
        this.persist(key, snapshot.cursor);
        break;
      }
    }
    void api
      .confirmSyncCursor({
        scopeKind: scope.kind,
        scopeId: scope.scopeId,
        deviceId: this.deviceId(),
        sequence: this.cursors[key] ?? "0",
      })
      .catch(() => undefined);
  }

  private async apply(event: SyncEventDTO): Promise<void> {
    for (const listener of this.listeners) await listener(event);
    this.persist(this.key({ kind: event.scopeKind, scopeId: event.scopeId }), event.sequence);
  }

  private persist(key: string, sequence: string): void {
    if (!this.accountId) return;
    this.cursors[key] = sequence;
    localStorage.setItem(`orrbit.sync.${this.accountId}`, JSON.stringify(this.cursors));
  }

  private readCursors(accountId: string): Record<string, string> {
    try {
      return JSON.parse(localStorage.getItem(`orrbit.sync.${accountId}`) ?? "{}");
    } catch {
      return {};
    }
  }

  private deviceId(): string {
    const key = "orrbit.sync.device";
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const value = crypto.randomUUID();
    localStorage.setItem(key, value);
    return value;
  }
}

export const syncManager = new SyncManager();
