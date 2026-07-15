import type { ReactNode } from "react";
import { OrrbitLogo } from "../../components/ui/OrrbitLogo.js";

interface StartupLayoutProps {
  title: string;
  description?: string;
  instanceLabel?: string | null;
  children: ReactNode;
}

export function StartupLayout({ title, description, instanceLabel, children }: StartupLayoutProps) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-bg">
      <div className="absolute inset-x-0 top-0 h-10 app-drag" />
      <div className="w-full max-w-md px-6">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <OrrbitLogo size={52} className="rounded-xl" />
          {instanceLabel && (
            <p className="text-xs uppercase tracking-wide text-content-muted">{instanceLabel}</p>
          )}
          <div>
            <h1 className="text-2xl font-semibold text-content">{title}</h1>
            {description && <p className="mt-2 text-sm text-content-muted">{description}</p>}
          </div>
        </div>
        <div className="rounded-2xl border border-border bg-bg-raised/60 p-6 shadow-lg shadow-black/10">
          {children}
        </div>
      </div>
    </div>
  );
}
