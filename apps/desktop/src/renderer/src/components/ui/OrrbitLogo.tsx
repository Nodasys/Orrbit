const LOGO_SRC = "./images/logo.png";

export function OrrbitLogo({ size = 40, className = "" }: { size?: number; className?: string }) {
  return (
    <img
      src={LOGO_SRC}
      alt="Orrbit"
      width={size}
      height={size}
      className={className}
      style={{ width: size, height: size, objectFit: "contain" }}
      draggable={false}
    />
  );
}

/** The planet on its own, without the tile: white on dark themes, the logo's navy on light ones. */
export function OrrbitMark({ width = 72, className = "" }: { width?: number; className?: string }) {
  const image = { width: 512, height: 315, style: { width, height: "auto" }, draggable: false };
  return (
    <span role="img" aria-label="Orrbit" className={className}>
      <img src="./images/logo-mark.png" alt="" className="hidden dark:block" {...image} />
      <img src="./images/logo-mark-navy.png" alt="" className="block dark:hidden" {...image} />
    </span>
  );
}
