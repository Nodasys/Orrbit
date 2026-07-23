import type { InstanceBootstrapDTO } from "@orrbit/shared";

export type StartupPhase =
  | "initializing"
  | "detecting_instance"
  | "waiting_for_instance"
  | "not_connected"
  | "unreachable"
  | "invalid_instance"
  | "incompatible"
  | "instance_not_configured"
  | "unauthenticated"
  | "authenticated"
  | "error";

export type StartupRoute =
  | "loading"
  | "welcome"
  | "connect"
  | "waiting"
  | "unconfigured"
  | "login"
  | "register"
  | "verify"
  | "recovery"
  | "invitation"
  | "setup"
  | "onboarding"
  | "unreachable"
  | "error"
  | "app";

export interface StartupRoutingInput {
  phase: StartupPhase;
  hasActiveConnection: boolean;
  bootstrap: InstanceBootstrapDTO | null;
  authStatus: "loading" | "authenticated" | "unauthenticated";
  userRequestedConnect: boolean;
}

export function resolveDeepLinkRoute(input: {
  action: "verify-email" | "confirm-email-change" | "reset-password" | "invitation";
  hasActiveConnection: boolean;
  bootstrap: InstanceBootstrapDTO | null;
  currentRoute: StartupRoute;
}): StartupRoute {
  if (!input.hasActiveConnection) return "connect";
  if (!input.bootstrap) return input.currentRoute;
  if (!input.bootstrap.configured) return "unconfigured";
  return input.action === "reset-password"
    ? "recovery"
    : input.action === "invitation"
      ? "invitation"
      : "verify";
}

export function resolveStartupRoute(input: StartupRoutingInput): StartupRoute {
  if (input.phase === "initializing" || input.phase === "detecting_instance") {
    return "loading";
  }

  if (input.phase === "waiting_for_instance") {
    return "waiting";
  }

  // Unconfigured instances must never open the app, even with a leftover session
  // from a previous install or from mid-wizard administrator creation.
  if (input.bootstrap && !input.bootstrap.configured && input.bootstrap.setupAllowed) {
    return "unconfigured";
  }

  if (
    (input.phase === "authenticated" || input.authStatus === "authenticated") &&
    input.bootstrap?.configured
  ) {
    return "app";
  }

  if (input.phase === "unreachable") {
    return "unreachable";
  }

  if (input.phase === "invalid_instance") {
    return "error";
  }

  if (input.phase === "incompatible") {
    return "error";
  }

  if (input.phase === "error") {
    return "error";
  }

  if (!input.hasActiveConnection || input.phase === "not_connected") {
    return input.userRequestedConnect ? "connect" : "welcome";
  }

  if (input.bootstrap?.configured) {
    return "login";
  }

  return "welcome";
}

export function canOpenSetupRoute(input: {
  bootstrap: InstanceBootstrapDTO | null;
  hasActiveConnection: boolean;
  phase: StartupPhase;
}): boolean {
  return (
    input.hasActiveConnection &&
    input.phase !== "unreachable" &&
    input.phase !== "invalid_instance" &&
    input.phase !== "incompatible" &&
    input.phase !== "waiting_for_instance" &&
    Boolean(input.bootstrap && !input.bootstrap.configured && input.bootstrap.setupAllowed)
  );
}

export function canOpenLoginRoute(input: {
  bootstrap: InstanceBootstrapDTO | null;
  hasActiveConnection: boolean;
  phase: StartupPhase;
}): boolean {
  return (
    input.hasActiveConnection &&
    input.phase !== "unreachable" &&
    input.phase !== "invalid_instance" &&
    input.phase !== "incompatible" &&
    input.phase !== "waiting_for_instance" &&
    Boolean(input.bootstrap?.configured)
  );
}
