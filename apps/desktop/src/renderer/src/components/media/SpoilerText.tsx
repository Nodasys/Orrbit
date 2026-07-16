import { useState } from "react";
import { useTranslation } from "react-i18next";
import { parseSpoilerSegments } from "@orrbit/shared";
import { cn } from "../../lib/cn.js";

export function SpoilerText({
  content,
  className,
  invert,
}: {
  content: string;
  className?: string;
  invert?: boolean;
}) {
  const segments = parseSpoilerSegments(content);
  if (!segments.some((s) => s.type === "spoiler")) {
    return <span className={className}>{content}</span>;
  }

  return (
    <span className={className}>
      {segments.map((segment, index) =>
        segment.type === "text" ? (
          <span key={index}>{segment.value}</span>
        ) : (
          <SpoilerSegment key={index} value={segment.value} invert={invert} />
        ),
      )}
    </span>
  );
}

function SpoilerSegment({ value, invert }: { value: string; invert?: boolean }) {
  const { t } = useTranslation();
  const [revealed, setRevealed] = useState(false);
  return (
    <button
      type="button"
      onClick={() => setRevealed((open) => !open)}
      aria-label={
        revealed
          ? t("message.hideSpoiler", { defaultValue: "Hide spoiler" })
          : t("message.revealSpoiler", { defaultValue: "Reveal spoiler" })
      }
      title={
        revealed
          ? t("message.hideSpoiler", { defaultValue: "Hide spoiler" })
          : t("message.revealSpoiler", { defaultValue: "Reveal spoiler" })
      }
      className={cn(
        "mx-0.5 inline rounded px-1 align-baseline transition select-none",
        revealed
          ? invert
            ? "bg-white/20 text-white"
            : "bg-bg-hover text-content"
          : invert
            ? "bg-white/35 text-transparent hover:bg-white/45"
            : "bg-content/85 text-transparent hover:bg-content/75",
      )}
    >
      <span className={cn(!revealed && "opacity-0")}>{value || "•••"}</span>
    </button>
  );
}
