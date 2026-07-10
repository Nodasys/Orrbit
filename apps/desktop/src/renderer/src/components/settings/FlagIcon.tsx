export function FlagIcon({
  locale,
  className = "h-4 w-5 shrink-0 rounded-sm border border-border/60",
}: {
  locale: "en" | "fr";
  className?: string;
}) {
  if (locale === "fr") {
    return (
      <svg
        viewBox="0 0 20 14"
        className={className}
        role="img"
        aria-label="French flag"
      >
        <rect width="6.67" height="14" fill="#002395" />
        <rect x="6.67" width="6.66" height="14" fill="#ffffff" />
        <rect x="13.33" width="6.67" height="14" fill="#ED2939" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 20 14"
      className={className}
      role="img"
      aria-label="United States flag"
    >
      <rect width="20" height="14" fill="#B22234" />
      <rect y="1.08" width="20" height="1.08" fill="#fff" />
      <rect y="3.23" width="20" height="1.08" fill="#fff" />
      <rect y="5.38" width="20" height="1.08" fill="#fff" />
      <rect y="7.54" width="20" height="1.08" fill="#fff" />
      <rect y="9.69" width="20" height="1.08" fill="#fff" />
      <rect y="11.85" width="20" height="1.08" fill="#fff" />
      <rect width="8" height="7.54" fill="#3C3B6E" />
    </svg>
  );
}
