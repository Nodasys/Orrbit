import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { OrrbitLogo } from "../../components/ui/OrrbitLogo.js";

interface EntryShellProps {
  title: string;
  description: string;
  instanceName?: string | null;
  focusKey?: string | number;
  children: ReactNode;
}

export function EntryShell({
  title,
  description,
  instanceName,
  focusKey,
  children,
}: EntryShellProps) {
  const { t } = useTranslation();
  const mainRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
    headingRef.current?.focus({ preventScroll: true });
  }, [focusKey]);
  return (
    <main
      ref={mainRef}
      className="relative grid h-full min-h-0 w-full overflow-y-auto bg-bg lg:grid-cols-[minmax(300px,0.9fr)_minmax(420px,1.1fr)]"
    >
      <div className="app-drag fixed inset-x-0 top-0 z-10 h-10" />
      <aside className="relative hidden min-h-full overflow-hidden border-r border-border bg-bg-raised lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="pointer-events-none absolute -left-32 top-1/4 size-96 rounded-full border border-accent/30" />
        <div className="pointer-events-none absolute -left-12 top-1/3 size-64 rounded-full border border-accent/20" />
        <div className="relative flex items-center gap-3">
          <OrrbitLogo size={44} className="rounded-xl" />
          <span className="text-xl font-semibold text-content">Orrbit</span>
        </div>
        <div className="relative max-w-md">
          <p className="text-sm font-medium uppercase tracking-[0.22em] text-accent">
            {t("entry.shell.eyebrow")}
          </p>
          <p className="mt-4 text-3xl font-semibold leading-tight text-content">
            {t("entry.shell.message")}
          </p>
          <p className="mt-4 text-sm leading-6 text-content-muted">
            {t("entry.shell.description")}
          </p>
        </div>
        <p className="relative text-xs text-content-muted">{t("entry.shell.private")}</p>
      </aside>

      <section className="flex min-h-full items-start justify-center px-5 py-14 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden">
            <OrrbitLogo size={44} className="rounded-xl" />
          </div>
          {instanceName && (
            <div className="mb-5 inline-flex max-w-full items-center gap-2 rounded-full border border-border bg-bg-raised px-3 py-1.5 text-xs text-content-muted">
              <span className="size-2 shrink-0 rounded-full bg-success" aria-hidden="true" />
              <span className="truncate">{instanceName}</span>
            </div>
          )}
          <header className="mb-7">
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="text-3xl font-semibold tracking-tight text-content outline-none"
            >
              {title}
            </h1>
            <p className="mt-2 text-sm leading-6 text-content-muted">{description}</p>
          </header>
          <div className="rounded-2xl border border-border bg-bg-raised p-5 shadow-theme sm:p-7">
            {children}
          </div>
          <p className="mt-6 text-center text-xs text-content-muted">{t("entry.shell.legal")}</p>
        </div>
      </section>
    </main>
  );
}
