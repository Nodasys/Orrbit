import type { ProfileBannerDTO } from "@orrbit/shared";
import { cn } from "../../lib/cn.js";

const GRADIENT_CSS: Record<string, string> = {
  midnight: "linear-gradient(135deg, #0f172a 0%, #1e3a5f 50%, #0ea5e9 100%)",
  ocean: "linear-gradient(135deg, #0c4a6e 0%, #0369a1 45%, #67e8f9 100%)",
  forest: "linear-gradient(135deg, #14532d 0%, #166534 50%, #86efac 100%)",
  ember: "linear-gradient(135deg, #7c2d12 0%, #c2410c 50%, #fdba74 100%)",
  slate: "linear-gradient(135deg, #1e293b 0%, #475569 50%, #cbd5e1 100%)",
};

export function ProfileBanner({
  banner,
  className,
  heightClass = "h-20",
}: {
  banner: ProfileBannerDTO;
  className?: string;
  heightClass?: string;
}) {
  if (banner.kind === "image" && banner.value) {
    return (
      <div
        className={cn("w-full overflow-hidden bg-bg-raised", heightClass, className)}
        style={{
          backgroundImage: `url(${banner.value})`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        }}
        role="img"
        aria-label="Profile banner"
      />
    );
  }
  if (banner.kind === "color" && banner.value) {
    return (
      <div
        className={cn("w-full", heightClass, className)}
        style={{ backgroundColor: banner.value }}
        aria-hidden
      />
    );
  }
  if (banner.kind === "gradient" && banner.value) {
    return (
      <div
        className={cn("w-full", heightClass, className)}
        style={{ backgroundImage: GRADIENT_CSS[banner.value] ?? GRADIENT_CSS.slate }}
        aria-hidden
      />
    );
  }
  return (
    <div
      className={cn(
        "w-full bg-gradient-to-br from-bg-raised via-bg-hover to-brand/20",
        heightClass,
        className,
      )}
      aria-hidden
    />
  );
}
