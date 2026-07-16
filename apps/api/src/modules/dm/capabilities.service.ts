import type { DmCapabilitiesDTO } from "@orrbit/shared";
import { env } from "../../config/env.js";

export function getDmCapabilities(): DmCapabilitiesDTO {
  return {
    editingEnabled: env.DM_EDITING_ENABLED,
    editWindowSeconds: env.DM_EDIT_WINDOW_SECONDS,
    editHistoryEnabled: env.DM_EDIT_HISTORY_ENABLED,
    editHistoryVisibility: env.DM_EDIT_HISTORY_VISIBILITY,
    threadsEnabled: env.DM_THREADS_ENABLED,
    forwardingEnabled: env.DM_FORWARDING_ENABLED,
    multiSelectLimit: env.DM_MULTI_SELECT_LIMIT,
    spoilersEnabled: env.DM_SPOILERS_ENABLED,
    maxRevisions: env.DM_MAX_REVISIONS,
  };
}
