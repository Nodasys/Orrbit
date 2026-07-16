import type { ScheduledMessageStatus, TemporaryPolicyKind } from "../constants/composer.js";
import type { MediaAttachmentDTO } from "./media-dto.js";

export interface ComposerCapabilitiesDTO {
  clipboardImagesEnabled: boolean;
  dragDropUploadsEnabled: boolean;
  voiceMessagesEnabled: boolean;
  voiceMaxDurationSeconds: number;
  voiceMaxSizeBytes: number;
  scheduledMessagesEnabled: boolean;
  scheduledMaxDaysAhead: number;
  scheduledMaxPerUser: number;
  temporaryMessagesEnabled: boolean;
  viewOnceEnabled: boolean;
  temporaryMaxLifetimeSeconds: number;
  temporaryAllowedKinds: TemporaryPolicyKind[];
  originalFileUploadsEnabled: boolean;
  maxFilesPerMessage: number;
  maxUploadBytes: number;
  maxImageBytes: number;
  maxVideoBytes: number;
  maxAudioBytes: number;
  maxDocumentBytes: number;
  galleryMaxVisibleItems: number;
  chunkedUploadsEnabled: boolean;
  spoilersEnabled: boolean;
  supportedVoiceMimeTypes: string[];
}

export interface TemporaryPolicyDTO {
  id: string;
  kind: TemporaryPolicyKind;
  durationSec: number | null;
  timerStartsOn: "send" | "first_view";
  state: "active" | "opened" | "partially_viewed" | "expired" | "pending_deletion" | "deleted";
  expiresAt: string | null;
  viewerHasOpened: boolean;
  canOpen: boolean;
  /** Honest product note: screenshots/screen recording cannot be prevented. */
  externalCaptureDisclaimer: true;
}

export interface ScheduledMessageDTO {
  id: string;
  channelId: string | null;
  dmConversationId: string | null;
  content: string;
  parentId: string | null;
  replyToMessageId: string | null;
  quotedMessageIds: string[];
  attachmentIds: string[];
  attachments: MediaAttachmentDTO[];
  captions: Array<string | null>;
  attachmentSpoilers: boolean[];
  temporaryKind: TemporaryPolicyKind | null;
  temporaryDurationSec: number | null;
  timezone: string | null;
  scheduledFor: string;
  status: ScheduledMessageStatus;
  failureReason: string | null;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
}

export interface ChannelDraftDTO {
  channelId: string;
  draftKey: string;
  content: string;
  replyToMessageId: string | null;
  updatedAt: string;
}

export interface TemporaryOpenResultDTO {
  policy: TemporaryPolicyDTO;
  accessToken: string;
  accessExpiresAt: string;
}
