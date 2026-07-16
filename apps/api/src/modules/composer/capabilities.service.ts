import type { ComposerCapabilitiesDTO, TemporaryPolicyKind } from "@orrbit/shared";
import { env } from "../../config/env.js";

export function getComposerCapabilities(): ComposerCapabilitiesDTO {
  const temporaryAllowedKinds: TemporaryPolicyKind[] = [];
  if (env.TEMPORARY_MESSAGES_ENABLED) {
    if (env.VIEW_ONCE_ENABLED) temporaryAllowedKinds.push("view_once");
    temporaryAllowedKinds.push("expire_after_duration", "expire_after_first_view");
  }

  return {
    clipboardImagesEnabled: env.CLIPBOARD_IMAGE_UPLOADS_ENABLED && env.ATTACHMENTS_ENABLED,
    dragDropUploadsEnabled: env.DRAG_DROP_UPLOADS_ENABLED && env.ATTACHMENTS_ENABLED,
    voiceMessagesEnabled: env.VOICE_MESSAGES_ENABLED && env.ATTACHMENTS_ENABLED,
    voiceMaxDurationSeconds: env.VOICE_MESSAGE_MAX_DURATION_SECONDS,
    voiceMaxSizeBytes: env.VOICE_MESSAGE_MAX_SIZE,
    scheduledMessagesEnabled: env.SCHEDULED_MESSAGES_ENABLED,
    scheduledMaxDaysAhead: env.SCHEDULED_MESSAGE_MAX_DAYS_AHEAD,
    scheduledMaxPerUser: env.SCHEDULED_MESSAGE_MAX_PER_USER,
    temporaryMessagesEnabled: env.TEMPORARY_MESSAGES_ENABLED,
    viewOnceEnabled: env.VIEW_ONCE_ENABLED && env.TEMPORARY_MESSAGES_ENABLED,
    temporaryMaxLifetimeSeconds: env.TEMPORARY_MESSAGE_MAX_LIFETIME,
    temporaryAllowedKinds,
    originalFileUploadsEnabled: env.ORIGINAL_FILE_UPLOADS_ENABLED,
    maxFilesPerMessage: env.ATTACHMENTS_MAX_FILES_PER_MESSAGE,
    maxUploadBytes: env.ATTACHMENTS_MAX_FILE_SIZE,
    maxImageBytes: 25 * 1024 * 1024,
    maxVideoBytes: 500 * 1024 * 1024,
    maxAudioBytes: 50 * 1024 * 1024,
    maxDocumentBytes: 100 * 1024 * 1024,
    galleryMaxVisibleItems: env.MESSAGE_GALLERY_MAX_VISIBLE_ITEMS,
    chunkedUploadsEnabled: env.CHUNKED_UPLOADS_ENABLED,
    spoilersEnabled: env.CHANNEL_SPOILERS_ENABLED || env.DM_SPOILERS_ENABLED,
    supportedVoiceMimeTypes: ["audio/webm", "audio/webm;codecs=opus", "audio/ogg", "audio/mp4"],
  };
}
