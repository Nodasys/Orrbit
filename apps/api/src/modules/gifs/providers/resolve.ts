import type { GifProviderMode } from "@orrbit/shared";
import type { WorkspaceGifSettings } from "@prisma/client";
import { decryptString } from "../../../lib/encryption.js";
import { prisma } from "../../../lib/prisma.js";
import { CustomGifProvider } from "./custom.provider.js";
import { GiphyGifProvider } from "./giphy.provider.js";
import { DisabledGifProvider, InternalGifProvider } from "./internal.provider.js";
import type { GifProvider } from "./types.js";

export interface WorkspaceGifContext {
  configuredMode: GifProviderMode;
  effectiveProvider: GifProvider;
  effectiveSource: GifProviderMode;
  settings: WorkspaceGifSettings;
  gifsEnabled: boolean;
  externalConfigured: boolean;
  externalOperational: boolean;
  uploadsEnabled: boolean;
}

export function decryptWorkspaceApiKey(settings: WorkspaceGifSettings): string | null {
  if (!settings.encryptedApiKey || !settings.keyIv || !settings.keyAuthTag || !settings.keyVersion) {
    return null;
  }
  try {
    return decryptString({
      ciphertext: settings.encryptedApiKey,
      iv: settings.keyIv,
      authTag: settings.keyAuthTag,
      keyVersion: settings.keyVersion,
    });
  } catch {
    return null;
  }
}

function buildExternalProvider(
  mode: GifProviderMode,
  apiKey: string,
  settings: WorkspaceGifSettings,
): GifProvider | null {
  switch (mode) {
    case "giphy":
      return new GiphyGifProvider(apiKey, settings.safeSearchLevel);
    case "custom":
      return new CustomGifProvider();
    default:
      return null;
  }
}

export async function resolveGifContext(workspaceId: string): Promise<WorkspaceGifContext> {
  const workspace = await prisma.workspace.findFirst({
    where: { id: workspaceId, deletedAt: null },
    select: { gifsEnabled: true },
  });

  const settings = await prisma.workspaceGifSettings.upsert({
    where: { workspaceId },
    create: { workspaceId },
    update: {},
  });

  const gifsEnabled = workspace?.gifsEnabled ?? true;
  const uploadsEnabled = settings.uploadsEnabled;
  const configuredMode: GifProviderMode = !gifsEnabled ? "disabled" : settings.provider;

  if (configuredMode === "disabled") {
    return {
      configuredMode,
      effectiveProvider: new DisabledGifProvider(),
      effectiveSource: "disabled",
      settings,
      gifsEnabled: false,
      externalConfigured: false,
      externalOperational: false,
      uploadsEnabled,
    };
  }

  if (configuredMode === "internal") {
    return {
      configuredMode,
      effectiveProvider: new InternalGifProvider(workspaceId),
      effectiveSource: "internal",
      settings,
      gifsEnabled: true,
      externalConfigured: false,
      externalOperational: false,
      uploadsEnabled,
    };
  }

  const apiKey = decryptWorkspaceApiKey(settings);
  const externalConfigured = Boolean(apiKey);
  const externalProvider = apiKey
    ? buildExternalProvider(configuredMode, apiKey, settings)
    : null;

  if (externalProvider) {
    return {
      configuredMode,
      effectiveProvider: externalProvider,
      effectiveSource: configuredMode,
      settings,
      gifsEnabled: true,
      externalConfigured: true,
      externalOperational: true,
      uploadsEnabled,
    };
  }

  return {
    configuredMode,
    effectiveProvider: new InternalGifProvider(workspaceId),
    effectiveSource: "internal",
    settings,
    gifsEnabled: true,
    externalConfigured: false,
    externalOperational: false,
    uploadsEnabled,
  };
}

export function externalFallbackMessage(mode: GifProviderMode): string {
  switch (mode) {
    case "giphy":
      return "GIPHY is not configured. Showing workspace library.";
    case "custom":
      return "Custom provider is not configured. Showing workspace library.";
    default:
      return "External GIF search is unavailable. Showing workspace library.";
  }
}
