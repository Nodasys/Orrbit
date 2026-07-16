import { useState } from "react";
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
  const [revealed, setRevealed] = useState(false);
  return (
    <button
      type="button"
      onClick={() => setRevealed(true)}
      aria-label="Spoiler"
      title=""
      className={cn(
        "mx-0.5 inline rounded px-0.5 align-baseline transition",
        revealed
          ? invert
            ? "bg-white/20 text-white"
            : "bg-bg-hover text-content"
          : invert
            ? "bg-white/30 text-transparent hover:bg-white/40"
            : "bg-content/80 text-transparent hover:bg-content/70",
      )}
    >
      {revealed ? value : "████"}
    </button>
  );
}
