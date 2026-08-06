/** Maximum source file size accepted before opening the image editor (10 MB). */
export const IMAGE_SOURCE_MAX_BYTES = 10 * 1024 * 1024;

/** Maximum processed upload size sent to the API after cropping (2 MB). */
export const IMAGE_PROCESSED_MAX_BYTES = 2 * 1024 * 1024;

/** Reject decoded images larger than this edge to avoid memory issues. */
export const IMAGE_MAX_SOURCE_DIMENSION = 8192;

export const IMAGE_ALLOWED_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
] as const;

export type ImageAllowedMimeType = (typeof IMAGE_ALLOWED_MIME_TYPES)[number];

export const IMAGE_ALLOWED_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp"] as const;

export type ImageCropShape = "circle" | "square" | "rectangle";

export type ImagePreviewShape = "circle" | "square" | "rounded-square";

export type ImageOutputFormat = "image/webp" | "image/png" | "image/jpeg";

export type ImageDestination = "user-avatar" | "workspace-icon" | "instance-icon" | "banner";

export interface ImageEditorPreset {
  id: ImageDestination;
  aspectRatio: number;
  cropShape: ImageCropShape;
  previewShape: ImagePreviewShape;
  outputWidth: number;
  outputHeight: number;
  minZoom: number;
  maxZoom: number;
  rotationEnabled: boolean;
  outputFormat: ImageOutputFormat;
  outputQuality: number;
  maxSourceBytes: number;
  minSourceWidth: number;
  minSourceHeight: number;
  maxSourceDimension: number;
}

export const AVATAR_IMAGE_PRESET: ImageEditorPreset = {
  id: "user-avatar",
  aspectRatio: 1,
  cropShape: "circle",
  previewShape: "circle",
  outputWidth: 512,
  outputHeight: 512,
  minZoom: 1,
  maxZoom: 4,
  rotationEnabled: true,
  outputFormat: "image/webp",
  outputQuality: 0.88,
  maxSourceBytes: IMAGE_SOURCE_MAX_BYTES,
  minSourceWidth: 128,
  minSourceHeight: 128,
  maxSourceDimension: IMAGE_MAX_SOURCE_DIMENSION,
};

export const WORKSPACE_ICON_IMAGE_PRESET: ImageEditorPreset = {
  id: "workspace-icon",
  aspectRatio: 1,
  cropShape: "square",
  previewShape: "rounded-square",
  outputWidth: 512,
  outputHeight: 512,
  minZoom: 1,
  maxZoom: 4,
  rotationEnabled: true,
  outputFormat: "image/webp",
  outputQuality: 0.88,
  maxSourceBytes: IMAGE_SOURCE_MAX_BYTES,
  minSourceWidth: 128,
  minSourceHeight: 128,
  maxSourceDimension: IMAGE_MAX_SOURCE_DIMENSION,
};

/** Group DM icons reuse the same square crop rules as workspace icons. */
export const GROUP_ICON_IMAGE_PRESET: ImageEditorPreset = {
  ...WORKSPACE_ICON_IMAGE_PRESET,
  id: "workspace-icon",
};

/** Reserved for future instance branding settings. */
export const INSTANCE_ICON_IMAGE_PRESET: ImageEditorPreset = {
  ...WORKSPACE_ICON_IMAGE_PRESET,
  id: "instance-icon",
};

export const BANNER_16_9_IMAGE_PRESET: ImageEditorPreset = {
  id: "banner",
  aspectRatio: 16 / 9,
  cropShape: "rectangle",
  previewShape: "square",
  outputWidth: 1600,
  outputHeight: 900,
  minZoom: 1,
  maxZoom: 4,
  rotationEnabled: false,
  outputFormat: "image/webp",
  outputQuality: 0.9,
  maxSourceBytes: IMAGE_SOURCE_MAX_BYTES,
  minSourceWidth: 640,
  minSourceHeight: 360,
  maxSourceDimension: IMAGE_MAX_SOURCE_DIMENSION,
};

export const BANNER_3_1_IMAGE_PRESET: ImageEditorPreset = {
  ...BANNER_16_9_IMAGE_PRESET,
  aspectRatio: 3,
  outputWidth: 1500,
  outputHeight: 500,
  minSourceWidth: 750,
  minSourceHeight: 250,
};
