import { useEffect, useMemo, useState } from "react";
import type { DataSaverMode, DataSaverPreferencesDTO, MediaVariantKind } from "@orrbit/shared";
import { api } from "../lib/api.js";
import { getResourcePolicy } from "../store/app-activity.js";

const DEFAULTS: DataSaverPreferencesDTO = {
  mode: "automatic",
  autoplayAnimatedMedia: true,
  autoplayVideos: false,
  preloadMedia: true,
  confirmLargeDownloads: true,
  largeDownloadThresholdBytes: 25 * 1024 * 1024,
  showDocumentPreviews: true,
  documentContentSearchEnabled: true,
  preferredPreviewQuality: "preview",
};

let cached: DataSaverPreferencesDTO | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const l of listeners) l();
}

export function getCachedDataSaver(): DataSaverPreferencesDTO {
  return cached ?? DEFAULTS;
}

export async function refreshDataSaverPreferences(): Promise<DataSaverPreferencesDTO> {
  try {
    const res = await api.getDataSaverPreferences();
    cached = res.preferences;
    notify();
    return cached;
  } catch {
    cached = cached ?? DEFAULTS;
    return cached;
  }
}

export async function saveDataSaverPreferences(
  next: DataSaverPreferencesDTO,
): Promise<DataSaverPreferencesDTO> {
  const res = await api.updateDataSaverPreferences(next);
  cached = res.preferences;
  notify();
  return cached;
}

function connectionLooksSlow(): boolean {
  if (typeof navigator === "undefined") return false;
  const conn = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  if (conn?.saveData) return true;
  const type = conn?.effectiveType;
  return type === "slow-2g" || type === "2g" || type === "3g";
}

export function resolveDataSaverActive(mode: DataSaverMode): boolean {
  if (mode === "always") return true;
  if (mode === "off") return false;
  return connectionLooksSlow() || getResourcePolicy().limitedNetwork;
}

export function useDataSaver() {
  const [prefs, setPrefs] = useState<DataSaverPreferencesDTO>(cached ?? DEFAULTS);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const onChange = () => {
      setPrefs(getCachedDataSaver());
      setTick((n) => n + 1);
    };
    listeners.add(onChange);
    if (!cached) void refreshDataSaverPreferences();
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  const active = useMemo(
    () => resolveDataSaverActive(prefs.mode),
    // tick forces recompute when Network Information hints change rarely; prefs.mode is primary
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prefs.mode, tick],
  );

  const preferredVariant = (overrideFull = false): MediaVariantKind => {
    if (overrideFull) return "fullscreen";
    if (!active) {
      return prefs.preferredPreviewQuality === "full"
        ? "fullscreen"
        : prefs.preferredPreviewQuality === "thumbnail"
          ? "thumbnail"
          : "preview";
    }
    return "thumbnail";
  };

  return {
    prefs,
    active,
    preferredVariant,
    refresh: refreshDataSaverPreferences,
    save: saveDataSaverPreferences,
  };
}
