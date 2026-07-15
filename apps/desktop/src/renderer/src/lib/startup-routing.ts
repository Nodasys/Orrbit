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
  | "setup"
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

export function resolveStartupRoute(input: StartupRoutingInput): StartupRoute {
  if (input.phase === "initializing" || input.phase === "detecting_instance") {
    return "loading";
  }

  if (input.phase === "waiting_for_instance") {
    return "waiting";
  }

  if (input.phase === "authenticated" || input.authStatus === "authenticated") {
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

  if (input.bootstrap && !input.bootstrap.configured && input.bootstrap.setupAllowed) {
    return "unconfigured";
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
