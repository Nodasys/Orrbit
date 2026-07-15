import { useTranslation } from "react-i18next";
import { AVATAR_IMAGE_PRESET, IMAGE_SOURCE_MAX_BYTES } from "@orrbit/shared";
import { Avatar } from "../ui/Avatar.js";
import { ImageUploadField } from "../image-editor/ImageUploadField.js";

export function AvatarUploader({
  displayName,
  avatarUrl,
  uploading,
  error,
  onUpload,
  onRemove,
}: {
  displayName: string;
  avatarUrl: string | null;
  uploading: boolean;
  error: string | null;
  onUpload: (file: File) => Promise<boolean>;
  onRemove: () => Promise<boolean>;
}) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-4 border-b border-border px-4 py-4 sm:flex-row sm:items-start">
      <Avatar name={displayName} avatarUrl={avatarUrl} size={72} className="shrink-0" />
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <p className="text-sm font-medium text-content">{t("profile.avatar")}</p>
          <p className="text-xs text-content-muted">
            {t("profile.avatarHint", {
              maxMb: Math.round(IMAGE_SOURCE_MAX_BYTES / (1024 * 1024)),
            })}
          </p>
        </div>
        <ImageUploadField
          preset={AVATAR_IMAGE_PRESET}
          previewLabel={displayName}
          currentImageUrl={avatarUrl}
          uploading={uploading}
          error={error}
          onUpload={onUpload}
          onRemove={onRemove}
          changeLabel={t("profile.changeAvatar")}
          removeLabel={t("profile.removeAvatar")}
        />
      </div>
    </div>
  );
}
