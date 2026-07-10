import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AVATAR_ALLOWED_MIME_TYPES, AVATAR_MAX_BYTES } from "@orrbit/shared";
import { Avatar } from "../ui/Avatar.js";
import { Button } from "../ui/Button.js";
import { Spinner } from "../ui/Spinner.js";
import { cn } from "../../lib/cn.js";

const ACCEPT = AVATAR_ALLOWED_MIME_TYPES.join(",");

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
  const inputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const shownUrl = previewUrl ?? avatarUrl;

  const validateFile = (file: File): string | null => {
    if (!AVATAR_ALLOWED_MIME_TYPES.includes(file.type as (typeof AVATAR_ALLOWED_MIME_TYPES)[number])) {
      return t("profile.avatarInvalidType");
    }
    if (file.size > AVATAR_MAX_BYTES) {
      return t("profile.avatarTooLarge", { maxMb: AVATAR_MAX_BYTES / (1024 * 1024) });
    }
    return null;
  };

  const handleSelect = async (file: File | undefined) => {
    if (!file) return;
    setLocalError(null);
    const validationError = validateFile(file);
    if (validationError) {
      setLocalError(validationError);
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(objectUrl);
    const ok = await onUpload(file);
    URL.revokeObjectURL(objectUrl);
    if (!ok) {
      setPreviewUrl(null);
    } else {
      setPreviewUrl(null);
    }
    if (inputRef.current) inputRef.current.value = "";
  };

  const handleRemove = async () => {
    setLocalError(null);
    setPreviewUrl(null);
    await onRemove();
  };

  const displayError = localError ?? error;

  return (
    <div className="flex flex-col gap-4 border-b border-border px-4 py-4 sm:flex-row sm:items-center">
      <Avatar name={displayName} avatarUrl={shownUrl} size={72} />
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <p className="text-sm font-medium text-content">{t("profile.avatar")}</p>
          <p className="text-xs text-content-muted">{t("profile.avatarHint")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            className="sr-only"
            onChange={(event) => void handleSelect(event.target.files?.[0])}
          />
          <Button
            size="sm"
            variant="subtle"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
          >
            {uploading ? (
              <span className="flex items-center gap-2">
                <Spinner className="h-3.5 w-3.5" />
                {t("profile.uploadingAvatar")}
              </span>
            ) : (
              t("profile.changeAvatar")
            )}
          </Button>
          {avatarUrl && (
            <Button
              size="sm"
              variant="ghost"
              disabled={uploading}
              onClick={() => void handleRemove()}
            >
              {t("profile.removeAvatar")}
            </Button>
          )}
        </div>
        {displayError && (
          <p className={cn("text-xs text-danger")} role="alert">
            {displayError}
          </p>
        )}
      </div>
    </div>
  );
}
