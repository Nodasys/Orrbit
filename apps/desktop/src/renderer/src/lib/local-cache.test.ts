import assert from "node:assert/strict";
import test from "node:test";
import type { DmMessageDTO, MessageDTO } from "@orrbit/shared";
import type { LocalCacheEntry, LocalCoreAccount } from "../../../preload/bridge-types.js";
import { useAuthStore } from "../store/auth.js";
import {
  CACHED_MESSAGES,
  keepChannelMessage,
  keepDmMessage,
  latestKept,
  readCachedRows,
  resetLocalCacheForTests,
  writeCachedRows,
} from "./local-cache.js";

interface LegacyItem {
  key: string;
  kind: "channel" | "dm";
  targetId: string;
  workspaceId?: string | null;
  messages: unknown[];
}

/** A fake bridge: the core (a map) and the older offline store (a list). */
function install(options: { coreDown?: boolean; legacy?: LegacyItem[] } = {}) {
  const core = new Map<string, string>();
  const accounts: LocalCoreAccount[] = [];
  let legacy = [...(options.legacy ?? [])];
  const calls = { legacyPuts: 0, legacyCleared: 0 };
  const down = () => {
    if (options.coreDown) throw new Error("local core unavailable");
  };
  (globalThis as { window?: unknown }).window = {
    orrbit: {
      localCore: {
        cacheGet: async (account: LocalCoreAccount, key: string) => {
          down();
          accounts.push(account);
          const payload = core.get(key);
          return payload ? { payload, updatedAt: 1 } : null;
        },
        cachePut: async (account: LocalCoreAccount, entry: LocalCacheEntry) => {
          down();
          accounts.push(account);
          core.set(entry.key, entry.payload);
          return true;
        },
      },
      offline: {
        load: async () => ({ drafts: [], outbox: [], attachments: [], cache: legacy }),
        putCache: async (record: LegacyItem) => {
          calls.legacyPuts += 1;
          legacy = [record, ...legacy.filter((item) => item.key !== record.key)];
        },
        clearCache: async () => {
          calls.legacyCleared += 1;
          legacy = [];
        },
      },
    },
  };
  resetLocalCacheForTests();
  useAuthStore.setState({ user: { id: "u1" } as never, status: "authenticated" });
  return { core, accounts, calls, legacy: () => legacy };
}

test("the older store's cache moves to the core once, never over a newer copy", async () => {
  const fake = install({
    legacy: [
      { key: "messages:channel:c1", kind: "channel", targetId: "c1", messages: [{ id: "old" }] },
      { key: "navigation:workspaces", kind: "channel", targetId: "u1", messages: [{ id: "w1" }] },
    ],
  });
  fake.core.set("messages:channel:c1", JSON.stringify([{ id: "newer" }]));

  assert.deepEqual(await readCachedRows("navigation:workspaces"), [{ id: "w1" }]);
  assert.deepEqual(await readCachedRows("messages:channel:c1"), [{ id: "newer" }]);
  assert.equal(fake.legacy().length, 0, "the older copy is emptied");
  assert.equal(fake.calls.legacyCleared, 1, "only once");
  assert.ok(fake.accounts.every((account) => account.userId === "u1" && account.instance));
});

test("writes go to the core; the older store only when the core is not running", async () => {
  const fake = install();
  await writeCachedRows("messages:channel:c1", "channel", "c1", [{ id: "m1" }], "w1");
  assert.equal(fake.core.get("messages:channel:c1"), JSON.stringify([{ id: "m1" }]));
  assert.equal(fake.calls.legacyPuts, 0);

  const offline = install({ coreDown: true });
  await writeCachedRows("messages:channel:c1", "channel", "c1", [{ id: "m1" }]);
  assert.equal(offline.calls.legacyPuts, 1);
  await writeCachedRows("messages:channel:c2", "channel", "c2", [{ id: "m2" }], null, {
    coreOnly: true,
  });
  assert.equal(offline.calls.legacyPuts, 1, "frequent snapshots never fall back");
  assert.deepEqual(await readCachedRows("messages:channel:c1"), [{ id: "m1" }], "read back");
});

test("nothing is read or written for nobody", async () => {
  const fake = install();
  useAuthStore.setState({ user: null });
  await writeCachedRows("navigation:workspaces", "channel", "x", [1]);
  assert.equal(await readCachedRows("navigation:workspaces"), null);
  assert.equal(fake.core.size, 0);
});

const sent = (id: string, extra: Partial<MessageDTO> = {}) =>
  ({ id, content: id, ...extra }) as unknown as MessageDTO;

test("only sent, lasting messages are kept, the latest ones", () => {
  assert.equal(keepChannelMessage(sent("a")), true);
  assert.equal(keepChannelMessage(sent("a", { deliveryState: "sent" })), true);
  assert.equal(keepChannelMessage(sent("a", { deliveryState: "sending" })), false);
  assert.equal(keepChannelMessage(sent("a", { clientTempId: "t" })), false);
  assert.equal(keepChannelMessage(sent("a", { temporary: { kind: "x" } as never })), false);

  const dm = (id: string, extra: Partial<DmMessageDTO> = {}) =>
    ({ id, ...extra }) as unknown as DmMessageDTO;
  assert.equal(keepDmMessage(dm("m")), true);
  assert.equal(keepDmMessage(dm("m", { deliveryState: "read" })), true);
  assert.equal(keepDmMessage(dm("temp-1")), false);
  assert.equal(keepDmMessage(dm("m", { deliveryState: "failed" })), false);
  assert.equal(keepDmMessage(dm("m", { temporary: { kind: "x" } as never })), false);

  const list = Array.from({ length: 250 }, (_, index) =>
    sent(`m${index}`, index === 249 ? { clientTempId: "t" } : {}),
  );
  const kept = latestKept(list, keepChannelMessage);
  assert.equal(kept.length, CACHED_MESSAGES);
  assert.equal(kept[0]?.id, "m149", "oldest first");
  assert.equal(kept.at(-1)?.id, "m248", "the unsent one is left out");
});
