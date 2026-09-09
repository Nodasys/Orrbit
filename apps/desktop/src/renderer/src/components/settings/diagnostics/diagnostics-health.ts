import type {
  DesktopUpdateStatus,
  DiagnosticsSnapshot,
  GlobalShortcutStatus,
} from "../../../../../preload/bridge-types.js";
import type { ConnectionPhase, ConnectionSnapshot } from "../../../lib/connection-manager.js";
import type { IconName } from "../../ui/Icons.js";

export type DiagnosticSeverity = "healthy" | "informational" | "warning" | "error" | "checking";

export type DiagnosticCategoryId =
  | "connection"
  | "messages"
  | "storage"
  | "application"
  | "updates";

export type DiagnosticIssueAction = "reconnect" | "retryMessages" | "repairCaches";

export interface DiagnosticMessageMetrics {
  queued: number;
  sending: number;
  failed: number;
  drafts: number;
  pendingAttachments: number;
  interruptedTransfers: number;
}

export interface DiagnosticCategorySummary {
  id: DiagnosticCategoryId;
  severity: DiagnosticSeverity;
  icon: IconName;
  statusKey: string;
  detailKey: string;
  detailParams?: Record<string, string | number>;
}

export interface DiagnosticIssue {
  id: string;
  severity: "warning" | "error";
  titleKey: string;
  detailKey: string;
  detailParams?: Record<string, string | number>;
  action?: DiagnosticIssueAction;
}

export interface DiagnosticsHealthModel {
  overall: DiagnosticSeverity;
  titleKey: string;
  detailKey: string;
  categories: DiagnosticCategorySummary[];
  issues: DiagnosticIssue[];
}

export interface BuildDiagnosticsHealthInput {
  connection: ConnectionSnapshot;
  messages: DiagnosticMessageMetrics;
  snapshot: DiagnosticsSnapshot | null;
  update: DesktopUpdateStatus | null;
  shortcut?: GlobalShortcutStatus | null;
  loadingSnapshot?: boolean;
}

const SEVERITY_RANK: Record<DiagnosticSeverity, number> = {
  healthy: 0,
  informational: 1,
  checking: 2,
  warning: 3,
  error: 4,
};

function worse(a: DiagnosticSeverity, b: DiagnosticSeverity): DiagnosticSeverity {
  return SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b;
}

function connectionCategory(connection: ConnectionSnapshot): DiagnosticCategorySummary {
  const phase = connection.phase;
  if (phase === "initializing" || phase === "authenticating" || phase === "synchronizing") {
    return {
      id: "connection",
      severity: "checking",
      icon: "wifi",
      statusKey: "desktopSystems.diagnostics.category.connection.checking",
      detailKey: "desktopSystems.diagnostics.category.connection.checkingDetail",
    };
  }
  if (phase === "connected" && connection.apiReachable && connection.socketConnected) {
    return {
      id: "connection",
      severity: "healthy",
      icon: "wifi",
      statusKey: "desktopSystems.diagnostics.category.connection.connected",
      detailKey: "desktopSystems.diagnostics.category.connection.connectedDetail",
    };
  }
  if (phase === "degraded" || (connection.apiReachable && !connection.socketConnected)) {
    return {
      id: "connection",
      severity: "warning",
      icon: "wifi",
      statusKey: "desktopSystems.diagnostics.category.connection.degraded",
      detailKey: "desktopSystems.diagnostics.category.connection.degradedDetail",
    };
  }
  if (phase === "reconnecting" || phase === "disconnected") {
    return {
      id: "connection",
      severity: "warning",
      icon: "refresh",
      statusKey: "desktopSystems.diagnostics.category.connection.reconnecting",
      detailKey: "desktopSystems.diagnostics.category.connection.reconnectingDetail",
    };
  }
  if (phase === "offline") {
    return {
      id: "connection",
      severity: "error",
      icon: "wifiOff",
      statusKey: "desktopSystems.diagnostics.category.connection.offline",
      detailKey: "desktopSystems.diagnostics.category.connection.offlineDetail",
    };
  }
  return {
    id: "connection",
    severity: "error",
    icon: "wifiOff",
    statusKey: "desktopSystems.diagnostics.category.connection.failed",
    detailKey: "desktopSystems.diagnostics.category.connection.failedDetail",
  };
}

function messagesCategory(messages: DiagnosticMessageMetrics): DiagnosticCategorySummary {
  if (messages.failed > 0) {
    return {
      id: "messages",
      severity: "error",
      icon: "message",
      statusKey: "desktopSystems.diagnostics.category.messages.failed",
      detailKey: "desktopSystems.diagnostics.category.messages.failedDetail",
      detailParams: { count: messages.failed },
    };
  }
  if (messages.interruptedTransfers > 0) {
    return {
      id: "messages",
      severity: "warning",
      icon: "message",
      statusKey: "desktopSystems.diagnostics.category.messages.interrupted",
      detailKey: "desktopSystems.diagnostics.category.messages.interruptedDetail",
      detailParams: { count: messages.interruptedTransfers },
    };
  }
  if (messages.queued > 0 || messages.sending > 0) {
    return {
      id: "messages",
      severity: "informational",
      icon: "send",
      statusKey: "desktopSystems.diagnostics.category.messages.pending",
      detailKey: "desktopSystems.diagnostics.category.messages.pendingDetail",
      detailParams: { queued: messages.queued, sending: messages.sending },
    };
  }
  return {
    id: "messages",
    severity: "healthy",
    icon: "message",
    statusKey: "desktopSystems.diagnostics.category.messages.healthy",
    detailKey: "desktopSystems.diagnostics.category.messages.healthyDetail",
  };
}

function storageCategory(
  snapshot: DiagnosticsSnapshot | null,
  loadingSnapshot: boolean,
): DiagnosticCategorySummary {
  if (!snapshot) {
    return {
      id: "storage",
      severity: loadingSnapshot ? "checking" : "informational",
      icon: "archive",
      statusKey: loadingSnapshot
        ? "desktopSystems.diagnostics.category.storage.checking"
        : "desktopSystems.diagnostics.category.storage.unavailable",
      detailKey: loadingSnapshot
        ? "desktopSystems.diagnostics.category.storage.checkingDetail"
        : "desktopSystems.diagnostics.category.storage.unavailableDetail",
    };
  }

  const used =
    (snapshot.storage.runtimeCacheBytes ?? 0) +
    (snapshot.storage.offlineStateBytes ?? 0) +
    (snapshot.storage.updateBytes ?? 0) +
    (snapshot.storage.mediaCacheBytes ?? 0) +
    (snapshot.storage.logBytes ?? 0);

  return {
    id: "storage",
    severity: "healthy",
    icon: "archive",
    statusKey: "desktopSystems.diagnostics.category.storage.healthy",
    detailKey: "desktopSystems.diagnostics.category.storage.healthyDetail",
    detailParams: { usedBytes: used },
  };
}

function applicationCategory(
  snapshot: DiagnosticsSnapshot | null,
  loadingSnapshot: boolean,
): DiagnosticCategorySummary {
  if (!snapshot) {
    return {
      id: "application",
      severity: loadingSnapshot ? "checking" : "informational",
      icon: "settings",
      statusKey: loadingSnapshot
        ? "desktopSystems.diagnostics.category.application.checking"
        : "desktopSystems.diagnostics.category.application.unavailable",
      detailKey: loadingSnapshot
        ? "desktopSystems.diagnostics.category.application.checkingDetail"
        : "desktopSystems.diagnostics.category.application.unavailableDetail",
    };
  }
  if (snapshot.application.safeMode) {
    return {
      id: "application",
      severity: "warning",
      icon: "alert",
      statusKey: "desktopSystems.diagnostics.category.application.safeMode",
      detailKey: "desktopSystems.diagnostics.category.application.safeModeDetail",
      detailParams: { version: snapshot.application.version },
    };
  }
  return {
    id: "application",
    severity: "healthy",
    icon: "settings",
    statusKey: "desktopSystems.diagnostics.category.application.healthy",
    detailKey: "desktopSystems.diagnostics.category.application.healthyDetail",
    detailParams: { version: snapshot.application.version },
  };
}

function updatesCategory(update: DesktopUpdateStatus | null): DiagnosticCategorySummary {
  if (!update) {
    return {
      id: "updates",
      severity: "informational",
      icon: "download",
      statusKey: "desktopSystems.diagnostics.category.updates.unavailable",
      detailKey: "desktopSystems.diagnostics.category.updates.unavailableDetail",
    };
  }
  if (update.lifecycle === "failed" || update.downloadPhase === "failed") {
    return {
      id: "updates",
      severity: "warning",
      icon: "alert",
      statusKey: "desktopSystems.diagnostics.category.updates.failed",
      detailKey: "desktopSystems.diagnostics.category.updates.failedDetail",
      detailParams: { channel: update.channel },
    };
  }
  if (update.readyToInstall || update.lifecycle === "waiting_install") {
    return {
      id: "updates",
      severity: "informational",
      icon: "download",
      statusKey: "desktopSystems.diagnostics.category.updates.ready",
      detailKey: "desktopSystems.diagnostics.category.updates.readyDetail",
      detailParams: {
        channel: update.channel,
        version: update.latestVersion ?? update.currentVersion,
      },
    };
  }
  if (
    update.updateAvailable ||
    update.lifecycle === "available" ||
    update.lifecycle === "downloading"
  ) {
    return {
      id: "updates",
      severity: "informational",
      icon: "download",
      statusKey: "desktopSystems.diagnostics.category.updates.available",
      detailKey: "desktopSystems.diagnostics.category.updates.availableDetail",
      detailParams: {
        channel: update.channel,
        version: update.latestVersion ?? "",
      },
    };
  }
  return {
    id: "updates",
    severity: "healthy",
    icon: "check",
    statusKey: "desktopSystems.diagnostics.category.updates.healthy",
    detailKey: "desktopSystems.diagnostics.category.updates.healthyDetail",
    detailParams: { channel: update.channel, version: update.currentVersion },
  };
}

function buildIssues(
  connection: ConnectionSnapshot,
  messages: DiagnosticMessageMetrics,
  snapshot: DiagnosticsSnapshot | null,
  update: DesktopUpdateStatus | null,
): DiagnosticIssue[] {
  const issues: DiagnosticIssue[] = [];
  const phase = connection.phase;

  if (phase === "offline") {
    issues.push({
      id: "connection-offline",
      severity: "error",
      titleKey: "desktopSystems.diagnostics.issues.offline.title",
      detailKey: "desktopSystems.diagnostics.issues.offline.detail",
      action: "reconnect",
    });
  } else if (phase === "failed") {
    issues.push({
      id: "connection-failed",
      severity: "error",
      titleKey: "desktopSystems.diagnostics.issues.failed.title",
      detailKey: "desktopSystems.diagnostics.issues.failed.detail",
      action: "reconnect",
    });
  } else if (
    phase === "degraded" ||
    (connection.apiReachable && !connection.socketConnected && phase === "connected")
  ) {
    issues.push({
      id: "realtime-unavailable",
      severity: "warning",
      titleKey: "desktopSystems.diagnostics.issues.realtime.title",
      detailKey: "desktopSystems.diagnostics.issues.realtime.detail",
      action: "reconnect",
    });
  } else if (phase === "reconnecting" || phase === "disconnected") {
    issues.push({
      id: "connection-reconnecting",
      severity: "warning",
      titleKey: "desktopSystems.diagnostics.issues.reconnecting.title",
      detailKey: "desktopSystems.diagnostics.issues.reconnecting.detail",
      action: "reconnect",
    });
  }

  if (messages.failed > 0) {
    issues.push({
      id: "messages-failed",
      severity: "error",
      titleKey: "desktopSystems.diagnostics.issues.messagesFailed.title",
      detailKey: "desktopSystems.diagnostics.issues.messagesFailed.detail",
      detailParams: { count: messages.failed },
      action: "retryMessages",
    });
  }

  if (snapshot?.application.safeMode) {
    issues.push({
      id: "safe-mode",
      severity: "warning",
      titleKey: "desktopSystems.diagnostics.issues.safeMode.title",
      detailKey: "desktopSystems.diagnostics.issues.safeMode.detail",
    });
  }

  if (update && (update.lifecycle === "failed" || update.downloadPhase === "failed")) {
    issues.push({
      id: "update-failed",
      severity: "warning",
      titleKey: "desktopSystems.diagnostics.issues.updateFailed.title",
      detailKey: "desktopSystems.diagnostics.issues.updateFailed.detail",
    });
  }

  return issues;
}

function overallFrom(
  categories: DiagnosticCategorySummary[],
  issues: DiagnosticIssue[],
): { overall: DiagnosticSeverity; titleKey: string; detailKey: string } {
  let overall: DiagnosticSeverity = "healthy";
  for (const category of categories) {
    overall = worse(overall, category.severity);
  }
  for (const issue of issues) {
    overall = worse(overall, issue.severity);
  }

  if (overall === "error") {
    return {
      overall,
      titleKey: "desktopSystems.diagnostics.overall.error",
      detailKey: "desktopSystems.diagnostics.overall.errorDetail",
    };
  }
  if (overall === "warning") {
    return {
      overall,
      titleKey: "desktopSystems.diagnostics.overall.warning",
      detailKey: "desktopSystems.diagnostics.overall.warningDetail",
    };
  }
  if (overall === "checking") {
    return {
      overall,
      titleKey: "desktopSystems.diagnostics.overall.checking",
      detailKey: "desktopSystems.diagnostics.overall.checkingDetail",
    };
  }
  if (overall === "informational") {
    return {
      overall,
      titleKey: "desktopSystems.diagnostics.overall.info",
      detailKey: "desktopSystems.diagnostics.overall.infoDetail",
    };
  }
  return {
    overall: "healthy",
    titleKey: "desktopSystems.diagnostics.overall.healthy",
    detailKey: "desktopSystems.diagnostics.overall.healthyDetail",
  };
}

export function buildDiagnosticsHealth(input: BuildDiagnosticsHealthInput): DiagnosticsHealthModel {
  const loadingSnapshot = input.loadingSnapshot ?? false;
  const categories = [
    connectionCategory(input.connection),
    messagesCategory(input.messages),
    storageCategory(input.snapshot, loadingSnapshot),
    applicationCategory(input.snapshot, loadingSnapshot),
    updatesCategory(input.update),
  ];
  const issues = buildIssues(input.connection, input.messages, input.snapshot, input.update);
  const overall = overallFrom(categories, issues);
  return {
    ...overall,
    categories,
    issues,
  };
}

export function connectionPhaseLabelKey(phase: ConnectionPhase): string {
  return `desktopSystems.diagnostics.phases.${phase}`;
}

export function severityIcon(severity: DiagnosticSeverity): IconName {
  switch (severity) {
    case "healthy":
      return "check";
    case "informational":
      return "info";
    case "checking":
      return "refresh";
    case "warning":
      return "alert";
    case "error":
      return "wifiOff";
  }
}
