import type {
  GifItemDTO,
  GifProviderMode,
  GifSafeSearchLevel,
  UpdateWorkspaceGifSettingsInput,
  WorkspaceGifSettingsDTO,
} from "@orrbit/shared";
import { env } from "../../config/env.js";
import { WORKSPACE_PERMISSIONS, roleAtLeast } from "@orrbit/shared";
import type { WorkspaceGifSettings } from "@prisma/client";
import { encryptString } from "../../lib/encryption.js";
import { prisma } from "../../lib/prisma.js";
import {
  requireWorkspaceMembership,
  requireWorkspacePermission,
} from "../../lib/permissions.js";
import { recordAuditEvent } from "../settings/audit.service.js";
import { getStorageUsedBytes } from "./gif-library.service.js";
import { GiphyGifProvider } from "./providers/giphy.provider.js";
import {
  decryptWorkspaceApiKey,
  resolveGifContext,
} from "./providers/resolve.js";

function maskApiKeyHint(apiKey: string): string {
  if (apiKey.length <= 4) return "****";
  return `...${apiKey.slice(-4)}`;
}

function toSettingsDTO(
  workspace: { gifsEnabled: boolean },
  settings: WorkspaceGifSettings,
  storageUsedBytes: number,
): WorkspaceGifSettingsDTO {
  const externalModes: GifProviderMode[] = ["giphy", "custom"];
  const externalApiKeyConfigured = Boolean(
    settings.encryptedApiKey && externalModes.includes(settings.provider),
  );
  return {
    gifsEnabled: workspace.gifsEnabled,
    provider: workspace.gifsEnabled ? settings.provider : "disabled",
    safeSearchLevel: settings.safeSearchLevel as GifSafeSearchLevel,
    uploadsEnabled: settings.uploadsEnabled,
    requireApproval: settings.requireApproval,
    searchLimitPerMinute: settings.searchLimitPerMinute,
    hourlyRequestCap: settings.hourlyRequestCap,
    dailyRequestCap: settings.dailyRequestCap,
    internalStorageLimitBytes: Number(settings.internalStorageLimitBytes),
    storageUsedBytes,
    externalApiKeyConfigured,
    externalApiKeyHint: null,
  };
}

export async function getWorkspaceGifSettings(
  userId: string,
  workspaceId: string,
): Promise<WorkspaceGifSettingsDTO> {
  const membership = await requireWorkspaceMembership(userId, workspaceId);
  const workspace = await prisma.workspace.findFirstOrThrow({
    where: { id: workspaceId, deletedAt: null },
    select: { gifsEnabled: true },
  });
  const settings = await prisma.workspaceGifSettings.upsert({
    where: { workspaceId },
    create: { workspaceId },
    update: {},
  });
  const storageUsedBytes = await getStorageUsedBytes(workspaceId);
  const dto = toSettingsDTO(workspace, settings, storageUsedBytes);
  if (roleAtLeast(membership.role, "admin") && dto.externalApiKeyConfigured) {
    const apiKey = decryptWorkspaceApiKey(settings);
    if (apiKey) dto.externalApiKeyHint = maskApiKeyHint(apiKey);
  }
  return dto;
}

export async function updateWorkspaceGifSettings(
  userId: string,
  workspaceId: string,
  input: UpdateWorkspaceGifSettingsInput,
): Promise<WorkspaceGifSettingsDTO> {
  const touchesProvider =
    input.provider !== undefined ||
    input.apiKey !== undefined ||
    input.clearApiKey === true ||
    input.hourlyRequestCap !== undefined ||
    input.dailyRequestCap !== undefined;

  await requireWorkspacePermission(
    userId,
    workspaceId,
    touchesProvider
      ? WORKSPACE_PERMISSIONS.MANAGE_GIF_PROVIDER
      : WORKSPACE_PERMISSIONS.MANAGE_GIFS,
  );

  const workspace = await prisma.workspace.findFirstOrThrow({
    where: { id: workspaceId, deletedAt: null },
    select: { gifsEnabled: true },
  });

  const current = await prisma.workspaceGifSettings.upsert({
    where: { workspaceId },
    create: { workspaceId },
    update: {},
  });

  const workspacePatch: { gifsEnabled?: boolean } = {};
  if (input.gifsEnabled !== undefined) workspacePatch.gifsEnabled = input.gifsEnabled;

  const settingsPatch: Partial<WorkspaceGifSettings> = {};
  if (input.provider !== undefined) settingsPatch.provider = input.provider;
  if (input.safeSearchLevel !== undefined) settingsPatch.safeSearchLevel = input.safeSearchLevel;
  if (input.uploadsEnabled !== undefined) settingsPatch.uploadsEnabled = input.uploadsEnabled;
  if (input.requireApproval !== undefined) settingsPatch.requireApproval = input.requireApproval;
  if (input.searchLimitPerMinute !== undefined) {
    settingsPatch.searchLimitPerMinute = input.searchLimitPerMinute;
  }
  if (input.hourlyRequestCap !== undefined) settingsPatch.hourlyRequestCap = input.hourlyRequestCap;
  if (input.dailyRequestCap !== undefined) settingsPatch.dailyRequestCap = input.dailyRequestCap;
  if (input.internalStorageLimitBytes !== undefined) {
    settingsPatch.internalStorageLimitBytes = BigInt(input.internalStorageLimitBytes);
  }

  if (input.clearApiKey) {
    settingsPatch.encryptedApiKey = null;
    settingsPatch.keyIv = null;
    settingsPatch.keyAuthTag = null;
    settingsPatch.keyVersion = null;
    settingsPatch.provider = "internal";
  } else if (input.apiKey?.trim()) {
    const encrypted = encryptString(input.apiKey.trim());
    settingsPatch.encryptedApiKey = encrypted.ciphertext;
    settingsPatch.keyIv = encrypted.iv;
    settingsPatch.keyAuthTag = encrypted.authTag;
    settingsPatch.keyVersion = encrypted.keyVersion;
  }

  const [updatedWorkspace, updatedSettings] = await prisma.$transaction([
    Object.keys(workspacePatch).length
      ? prisma.workspace.update({
          where: { id: workspaceId },
          data: workspacePatch,
          select: { gifsEnabled: true },
        })
      : prisma.workspace.findFirstOrThrow({
          where: { id: workspaceId },
          select: { gifsEnabled: true },
        }),
    prisma.workspaceGifSettings.update({
      where: { id: current.id },
      data: settingsPatch,
    }),
  ]);

  await recordAuditEvent({
    actorId: userId,
    workspaceId,
    action: "workspace.gif_settings.updated",
    targetType: "workspace",
    targetId: workspaceId,
    metadata: {
      provider: updatedSettings.provider,
      gifsEnabled: updatedWorkspace.gifsEnabled,
      uploadsEnabled: updatedSettings.uploadsEnabled,
      requireApproval: updatedSettings.requireApproval,
    },
  });

  const storageUsedBytes = await getStorageUsedBytes(workspaceId);
  return toSettingsDTO(updatedWorkspace, updatedSettings, storageUsedBytes);
}

export async function testWorkspaceGifProvider(
  userId: string,
  workspaceId: string,
): Promise<{ ok: boolean; message: string }> {
  await requireWorkspacePermission(
    userId,
    workspaceId,
    WORKSPACE_PERMISSIONS.MANAGE_GIF_PROVIDER,
  );
  const context = await resolveGifContext(workspaceId);
  if (context.configuredMode !== "giphy" || !context.externalConfigured) {
    return { ok: false, message: "GIPHY is not configured for this workspace" };
  }
  const apiKey = decryptWorkspaceApiKey(context.settings);
  if (!apiKey) return { ok: false, message: "Invalid GIPHY credentials" };
  const provider = new GiphyGifProvider(apiKey, context.settings.safeSearchLevel);
  const health = await provider.healthCheck();
  await recordAuditEvent({
    actorId: userId,
    workspaceId,
    action: health.available ? "workspace.gif_provider.test_succeeded" : "workspace.gif_provider.test_failed",
    targetType: "workspace",
    targetId: workspaceId,
    metadata: { provider: "giphy" },
  });
  return health.available
    ? { ok: true, message: "Connection successful" }
    : { ok: false, message: "Invalid GIPHY credentials" };
}

export async function removeWorkspaceGifProviderKey(
  userId: string,
  workspaceId: string,
): Promise<WorkspaceGifSettingsDTO> {
  return updateWorkspaceGifSettings(userId, workspaceId, {
    clearApiKey: true,
    provider: "internal",
  });
}

export async function gifItemFromFavorite(
  workspaceId: string,
  favorite: {
    provider: string;
    providerGifId: string | null;
    internalGifId: string | null;
    metadata?: unknown;
  },
): Promise<GifItemDTO | null> {
  if (favorite.internalGifId) {
    const item = await prisma.workspaceGif.findFirst({
      where: { id: favorite.internalGifId, workspaceId, deletedAt: null, isApproved: true },
      select: { id: true, title: true, width: true, height: true },
    });
    if (!item) return null;
    const url = `${env.PUBLIC_BASE_URL}/api/workspaces/${workspaceId}/gifs/${item.id}/file`;
    return {
      provider: "internal",
      providerGifId: item.id,
      internalGifId: item.id,
      title: item.title,
      originalUrl: url,
      previewUrl: url,
      width: item.width,
      height: item.height,
    };
  }
  if (favorite.provider === "giphy" && favorite.providerGifId) {
    const meta = favorite.metadata as Record<string, unknown>;
    if (typeof meta.originalUrl === "string" && typeof meta.previewUrl === "string") {
      return {
        provider: "giphy",
        providerGifId: favorite.providerGifId,
        title: typeof meta.title === "string" ? meta.title : null,
        originalUrl: meta.originalUrl,
        previewUrl: meta.previewUrl,
        width: typeof meta.width === "number" ? meta.width : null,
        height: typeof meta.height === "number" ? meta.height : null,
        attribution: { label: "GIPHY", url: "https://giphy.com" },
      };
    }
  }
  return null;
}
