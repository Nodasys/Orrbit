import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { pushDismissHandler } from "../../commands/dismiss.js";
import { focusableElements, trapTabKey } from "../../lib/focus.js";
import { Button } from "./Button.js";

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

export function Modal({ open, title, onClose, children, footer }: ModalProps) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => {
      if (dialogRef.current) focusableElements(dialogRef.current).at(0)?.focus();
    }, 0);
    const dismiss = pushDismissHandler(() => {
      onCloseRef.current();
      return true;
    });
    return () => {
      window.clearTimeout(timer);
      dismiss();
      previous?.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 p-4"
      data-orrbit-modal
      role="presentation"
      onMouseDown={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-md rounded-lg border border-border bg-bg-panel shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={(event) => trapTabKey(event.currentTarget, event)}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="text-base font-semibold text-content">{title}</h2>
          <Button variant="ghost" size="sm" onClick={onClose} className="px-2">
            <span className="sr-only">{t("common.close", { defaultValue: "Close" })}</span>
            <span aria-hidden="true">✕</span>
          </Button>
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && (
          <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>
        )}
      </div>
    </div>
  );
}
