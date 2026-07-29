import { open, rename, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { mkdir } from "node:fs/promises";

export const E2EE_STATE_VERSION = 1;

export interface E2eeOutboundRecord {
  idempotencyKey: string;
  opaqueEnvelopeBase64: string;
  deviceDirectoryVersion: string;
  committedAt: string;
}

export interface E2eeDeviceState {
  deviceId: string;
  revision: number;
  deviceDirectoryVersion: string;
  outbox: E2eeOutboundRecord[];
}

export interface E2eeFoundationState {
  version: typeof E2EE_STATE_VERSION;
  accounts: Record<string, Record<string, E2eeDeviceState>>;
}

export const emptyE2eeFoundationState = (): E2eeFoundationState => ({
  version: E2EE_STATE_VERSION,
  accounts: {},
});

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validVersion(value: unknown): value is string {
  return typeof value === "string" && /^(0|[1-9][0-9]{0,19})$/.test(value);
}

export function validateE2eeFoundationState(
  value: unknown,
): E2eeFoundationState {
  const candidate = value as Partial<E2eeFoundationState> | null;
  if (
    !candidate ||
    candidate.version !== E2EE_STATE_VERSION ||
    !candidate.accounts ||
    typeof candidate.accounts !== "object" ||
    Array.isArray(candidate.accounts)
  ) {
    throw new Error("E2EE_STATE_CORRUPT");
  }
  for (const [accountId, devices] of Object.entries(candidate.accounts)) {
    if (
      !UUID.test(accountId) ||
      !devices ||
      typeof devices !== "object" ||
      Array.isArray(devices)
    ) {
      throw new Error("E2EE_STATE_CORRUPT");
    }
    for (const [deviceId, state] of Object.entries(devices)) {
      if (
        !UUID.test(deviceId) ||
        state.deviceId !== deviceId ||
        !Number.isSafeInteger(state.revision) ||
        state.revision < 0 ||
        !validVersion(state.deviceDirectoryVersion) ||
        !Array.isArray(state.outbox) ||
        state.outbox.length > 1_000 ||
        state.outbox.some(
          (item) =>
            typeof item.idempotencyKey !== "string" ||
            item.idempotencyKey.length < 1 ||
            item.idempotencyKey.length > 200 ||
            typeof item.opaqueEnvelopeBase64 !== "string" ||
            item.opaqueEnvelopeBase64.length > 2_000_000 ||
            !validVersion(item.deviceDirectoryVersion) ||
            !Number.isFinite(Date.parse(item.committedAt)),
        )
      ) {
        throw new Error("E2EE_STATE_CORRUPT");
      }
    }
  }
  return candidate as E2eeFoundationState;
}

export function initializeE2eeDevice(
  state: E2eeFoundationState,
  input: {
    accountId: string;
    deviceId: string;
    deviceDirectoryVersion: string;
  },
): E2eeFoundationState {
  if (
    !UUID.test(input.accountId) ||
    !UUID.test(input.deviceId) ||
    !validVersion(input.deviceDirectoryVersion)
  ) {
    throw new Error("Invalid E2EE foundation identity");
  }
  const accounts = structuredClone(state.accounts);
  const devices = (accounts[input.accountId] ??= {});
  devices[input.deviceId] ??= {
    deviceId: input.deviceId,
    revision: 0,
    deviceDirectoryVersion: input.deviceDirectoryVersion,
    outbox: [],
  };
  return { version: E2EE_STATE_VERSION, accounts };
}

export function commitE2eeOutbound(
  state: E2eeFoundationState,
  input: {
    accountId: string;
    deviceId: string;
    expectedRevision: number;
    idempotencyKey: string;
    opaqueEnvelopeBase64: string;
    deviceDirectoryVersion: string;
    committedAt?: string;
  },
): E2eeFoundationState {
  const current = state.accounts[input.accountId]?.[input.deviceId];
  if (!current) throw new Error("E2EE_DEVICE_STATE_MISSING");
  const duplicate = current.outbox.find(
    (item) => item.idempotencyKey === input.idempotencyKey,
  );
  if (duplicate) return state;
  if (current.revision !== input.expectedRevision) {
    throw new Error("E2EE_STATE_REVISION_MISMATCH");
  }
  if (
    !validVersion(input.deviceDirectoryVersion) ||
    typeof input.idempotencyKey !== "string" ||
    !input.idempotencyKey ||
    input.idempotencyKey.length > 200 ||
    typeof input.opaqueEnvelopeBase64 !== "string" ||
    !input.opaqueEnvelopeBase64 ||
    input.opaqueEnvelopeBase64.length > 2_000_000
  ) {
    throw new Error("Invalid E2EE outbound record");
  }
  const accounts = structuredClone(state.accounts);
  const next = accounts[input.accountId]![input.deviceId]!;
  next.revision += 1;
  next.deviceDirectoryVersion = input.deviceDirectoryVersion;
  next.outbox.push({
    idempotencyKey: input.idempotencyKey,
    opaqueEnvelopeBase64: input.opaqueEnvelopeBase64,
    deviceDirectoryVersion: input.deviceDirectoryVersion,
    committedAt: input.committedAt ?? new Date().toISOString(),
  });
  return { version: E2EE_STATE_VERSION, accounts };
}

export async function atomicReplaceFile(
  path: string,
  data: Uint8Array,
  afterTemporaryWrite?: () => void | Promise<void>,
): Promise<void> {
  const temporaryPath = `${path}.tmp`;
  await mkdir(dirname(path), { recursive: true });
  const handle = await open(temporaryPath, "w", 0o600);
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await afterTemporaryWrite?.();
    await rename(temporaryPath, path);
  } catch (error) {
    await unlink(temporaryPath).catch(() => undefined);
    throw error;
  }
}
