import { parseSpoilerSegments } from "@orrbit/shared";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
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
  return <SpoilerReveal invert={invert}>{value || "•••"}</SpoilerReveal>;
}

/**
 * Hidden until clicked. A span with a button role rather than a button, so a spoiler may hold
 * mentions and links, which are buttons themselves.
 */
export function SpoilerReveal({ children, invert }: { children: ReactNode; invert?: boolean }) {
  const { t } = useTranslation();
  const [revealed, setRevealed] = useState(false);
  const label = revealed
    ? t("message.hideSpoiler", { defaultValue: "Hide spoiler" })
    : t("message.revealSpoiler", { defaultValue: "Reveal spoiler" });
  const toggle = () => setRevealed((open) => !open);
  return (
    <span
      role="button"
      tabIndex={0}
      aria-expanded={revealed}
      aria-label={revealed ? undefined : label}
      title={label}
      onClick={(event) => {
        if (revealed && event.target !== event.currentTarget) return;
        event.stopPropagation();
        toggle();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        toggle();
      }}
      className={cn(
        "mx-0.5 inline cursor-pointer rounded px-1 align-baseline transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand",
        revealed
          ? invert
            ? "bg-white/20 text-white"
            : "bg-bg-hover text-content"
          : invert
            ? "select-none bg-white/35 text-transparent hover:bg-white/45"
            : "select-none bg-content/85 text-transparent hover:bg-content/75",
      )}
    >
      <span className={cn(!revealed && "pointer-events-none opacity-0")}>{children}</span>
    </span>
  );
}
