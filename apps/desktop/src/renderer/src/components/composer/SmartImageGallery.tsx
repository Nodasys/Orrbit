import { useMemo, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import type { MediaAttachmentDTO } from "@orrbit/shared";
import { cn } from "../../lib/cn.js";
import { useAuthenticatedMediaUrl } from "../media/useAuthenticatedMediaUrl.js";
import { ImageViewer } from "../media/ImageViewer.js";
import { Icon } from "../ui/Icons.js";

function thumbVariant(attachment: MediaAttachmentDTO) {
  if (attachment.urls.preview) return "preview" as const;
  if (attachment.urls.thumbnail) return "thumbnail" as const;
  if (attachment.urls.original) return "original" as const;
  return "primary" as const;
}

function GalleryThumb({
  attachment,
  className,
  style,
  overlay,
  objectFit = "cover",
  onOpen,
}: {
  attachment: MediaAttachmentDTO;
  className?: string;
  style?: CSSProperties;
  overlay?: string;
  objectFit?: "cover" | "contain";
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const [spoilerRevealed, setSpoilerRevealed] = useState(!attachment.isSpoiler);
  const variant = thumbVariant(attachment);
  const canShow = Boolean(attachment.urls[variant] || attachment.urls.primary);
  const { url, loading } = useAuthenticatedMediaUrl(
    attachment.id,
    variant,
    canShow && (!attachment.isSpoiler || spoilerRevealed),
  );

  // Compact spoiler card — never inherit the full image aspect ratio while hidden.
  if (attachment.isSpoiler && !spoilerRevealed) {
    return (
      <button
        type="button"
        onClick={() => setSpoilerRevealed(true)}
        className={cn(
          "flex h-[108px] w-full max-w-[240px] flex-col items-center justify-center gap-1.5 rounded-lg border border-border bg-bg-raised text-content-muted transition hover:bg-bg-hover hover:text-content focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand",
          className,
        )}
      >
        <Icon name="eyeOff" size={18} />
        <span className="text-[11px] font-medium">
          {t("dm.spoilerTap", { defaultValue: "Spoiler — tap to reveal" })}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onOpen()}
      style={style}
      className={cn(
        "relative overflow-hidden rounded-lg bg-bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand",
        className,
      )}
    >
      {url ? (
        <img
          src={url}
          alt=""
          className={cn(
            "h-full w-full",
            objectFit === "contain" ? "object-contain" : "object-cover",
          )}
          loading="lazy"
        />
      ) : (
        <div className="flex h-full min-h-[96px] items-center justify-center text-[11px] text-content-faint">
          {loading ? "…" : "Image"}
        </div>
      )}
      {overlay && (
        <span className="absolute inset-0 flex items-center justify-center bg-overlay/45 text-lg font-semibold text-white">
          {overlay}
        </span>
      )}
    </button>
  );
}

/** Adaptive mosaic for multiple images in one message. */
export function SmartImageGallery({
  images,
  maxVisible = 4,
}: {
  images: MediaAttachmentDTO[];
  maxVisible?: number;
}) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const visible = useMemo(() => images.slice(0, maxVisible), [images, maxVisible]);
  const overflow = Math.max(0, images.length - maxVisible);

  if (images.length === 0) return null;

  if (images.length === 1) {
    const item = images[0]!;
    const ratio =
      item.width && item.height && item.width > 0 && item.height > 0
        ? item.width / item.height
        : 4 / 3;
    const wide = ratio >= 1.4;
    return (
      <>
        <GalleryThumb
          attachment={item}
          objectFit="contain"
          className={cn(
            "block bg-overlay/10",
            item.isSpoiler
              ? undefined
              : wide
                ? "max-h-[280px] w-full max-w-[420px]"
                : "max-h-[320px] max-w-[280px]",
          )}
          style={
            item.isSpoiler
              ? undefined
              : {
                  aspectRatio: String(ratio),
                  width: wide ? "min(100%, 420px)" : undefined,
                }
          }
          onOpen={() => setLightboxIndex(0)}
        />
        {lightboxIndex != null && (
          <ImageViewer
            attachments={images}
            index={lightboxIndex}
            onClose={() => setLightboxIndex(null)}
            onIndexChange={setLightboxIndex}
          />
        )}
      </>
    );
  }

  if (images.length === 2) {
    return (
      <>
        <div className="grid max-h-[240px] max-w-[360px] grid-cols-2 gap-1">
          {visible.map((item, index) => (
            <GalleryThumb
              key={item.id}
              attachment={item}
              className="aspect-square min-h-0"
              onOpen={() => setLightboxIndex(index)}
            />
          ))}
        </div>
        {lightboxIndex != null && (
          <ImageViewer
            attachments={images}
            index={lightboxIndex}
            onClose={() => setLightboxIndex(null)}
            onIndexChange={setLightboxIndex}
          />
        )}
      </>
    );
  }

  if (images.length === 3) {
    return (
      <>
        <div className="grid max-h-[260px] max-w-[360px] grid-cols-2 grid-rows-2 gap-1">
          <GalleryThumb
            attachment={visible[0]!}
            className="row-span-2 min-h-0"
            onOpen={() => setLightboxIndex(0)}
          />
          <GalleryThumb
            attachment={visible[1]!}
            className="min-h-0"
            onOpen={() => setLightboxIndex(1)}
          />
          <GalleryThumb
            attachment={visible[2]!}
            className="min-h-0"
            onOpen={() => setLightboxIndex(2)}
          />
        </div>
        {lightboxIndex != null && (
          <ImageViewer
            attachments={images}
            index={lightboxIndex}
            onClose={() => setLightboxIndex(null)}
            onIndexChange={setLightboxIndex}
          />
        )}
      </>
    );
  }

  return (
    <>
      <div className="grid max-h-[260px] max-w-[360px] grid-cols-2 gap-1">
        {visible.map((item, index) => (
          <GalleryThumb
            key={item.id}
            attachment={item}
            className="aspect-[4/3] min-h-0"
            overlay={
              overflow > 0 && index === visible.length - 1 ? `+${overflow}` : undefined
            }
            onOpen={() =>
              setLightboxIndex(
                index === visible.length - 1 && overflow > 0 ? maxVisible - 1 : index,
              )
            }
          />
        ))}
      </div>
      {lightboxIndex != null && (
        <ImageViewer
          attachments={images}
          index={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onIndexChange={setLightboxIndex}
        />
      )}
    </>
  );
}
