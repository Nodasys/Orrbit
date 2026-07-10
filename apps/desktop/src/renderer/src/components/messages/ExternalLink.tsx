import { useTranslation } from "react-i18next";
import { isSafeExternalUrl } from "@orrbit/shared";
import { openExternalUrl } from "../../lib/openExternal.js";
import { useToastStore } from "../../store/toast.js";
import { cn } from "../../lib/cn.js";

interface ExternalLinkProps {
  href: string;
  className?: string;
  children?: React.ReactNode;
}

export function ExternalLink({ href, className, children }: ExternalLinkProps) {
  const { t } = useTranslation();
  const pushToast = useToastStore((state) => state.push);

  if (!isSafeExternalUrl(href)) {
    return <span className={className}>{children ?? href}</span>;
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "app-no-drag break-all text-brand underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand",
        className,
      )}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void openExternalUrl(href).then((ok) => {
          if (!ok) pushToast(t("message.openLinkFailed"), "error");
        });
      }}
    >
      {children ?? href}
    </a>
  );
}
