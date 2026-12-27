import { redactSensitive } from "@orrbit/shared";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { reportRendererError } from "../lib/crash-reports.js";

interface ErrorBoundaryProps {
  children: ReactNode;
  onRetry?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    reportRendererError(error, info.componentStack);
    void window.orrbit.diagnostics.logStartup({
      process: "renderer",
      stage: "renderer_startup",
      outcome: "failed",
      durationMs: 0,
      errorCategory: "RENDERER_EXCEPTION",
    });
    if (import.meta.env.DEV) {
      console.error(
        "[Orrbit] UI error boundary caught:",
        redactSensitive(error),
        redactSensitive(info.componentStack),
      );
    }
  }

  private retry = (): void => {
    this.setState({ hasError: false });
    this.props.onRetry?.();
  };

  override render(): ReactNode {
    if (this.state.hasError) {
      return <ErrorFallback onRetry={this.retry} />;
    }
    return this.props.children;
  }
}

function ErrorFallback({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 bg-bg px-6 text-center">
      <div className="text-lg font-semibold text-content">{t("errors.boundaryTitle")}</div>
      <p className="max-w-md text-sm text-content-muted">{t("errors.boundaryMessage")}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={onRetry}
          className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-brand-fg hover:bg-brand-hover"
        >
          {t("errors.retry")}
        </button>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-md border border-border px-4 py-2 text-sm text-content-muted hover:bg-bg-hover hover:text-content"
        >
          {t("errors.reload")}
        </button>
        <button
          type="button"
          onClick={() => void window.orrbit.diagnostics.openLogs()}
          className="rounded-md border border-border px-4 py-2 text-sm text-content-muted hover:bg-bg-hover hover:text-content"
        >
          {t("startup.recovery.openLogs")}
        </button>
        <button
          type="button"
          onClick={() => void window.orrbit.recovery.restartSafeOnce()}
          className="rounded-md border border-border px-4 py-2 text-sm text-content-muted hover:bg-bg-hover hover:text-content"
        >
          {t("startup.recovery.safeMode")}
        </button>
      </div>
    </div>
  );
}
