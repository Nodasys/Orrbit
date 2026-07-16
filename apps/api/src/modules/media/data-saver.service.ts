import {
  dataSaverPreferencesSchema,
  DISCOVERY_LIMITS,
  type DataSaverPreferencesDTO,
  type DataSaverPreferencesInput,
} from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";

const DEFAULTS: DataSaverPreferencesDTO = {
  mode: "automatic",
  autoplayAnimatedMedia: true,
  autoplayVideos: false,
  preloadMedia: true,
  confirmLargeDownloads: true,
  largeDownloadThresholdBytes: DISCOVERY_LIMITS.LARGE_DOWNLOAD_WARNING_BYTES,
  showDocumentPreviews: true,
  documentContentSearchEnabled: true,
  preferredPreviewQuality: "preview",
};

export async function getDataSaverPreferences(userId: string): Promise<DataSaverPreferencesDTO> {
  const row = await prisma.userPreference.findUnique({ where: { userId } });
  const prefs = (row?.preferences ?? {}) as Record<string, unknown>;
  const dataSaver = prefs.dataSaver;
  const parsed = dataSaverPreferencesSchema.safeParse(dataSaver ?? {});
  return parsed.success ? parsed.data : { ...DEFAULTS };
}

export async function updateDataSaverPreferences(
  userId: string,
  input: DataSaverPreferencesInput,
): Promise<DataSaverPreferencesDTO> {
  const next = dataSaverPreferencesSchema.parse(input);
  const existing = await prisma.userPreference.findUnique({ where: { userId } });
  const prefs = {
    ...((existing?.preferences ?? {}) as Record<string, unknown>),
    dataSaver: next,
  };
  await prisma.userPreference.upsert({
    where: { userId },
    create: { userId, preferences: prefs as object, version: 1 },
    update: { preferences: prefs as object, version: { increment: 1 } },
  });
  return next;
}
