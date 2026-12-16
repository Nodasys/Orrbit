import type { InstallationState, InstallationWizardStep } from "@orrbit/shared";

export const WIZARD_STEP_ORDER: InstallationWizardStep[] = [
  "welcome",
  "language",
  "administrator",
  "instance",
  "storage",
  "network",
  "startup",
  "backup",
  "review",
  "applying",
  "success",
];

export const STATE_TO_STEP: Record<InstallationState, InstallationWizardStep> = {
  not_started: "welcome",
  language_selection: "language",
  administrator_creation: "administrator",
  instance_configuration: "instance",
  storage_configuration: "storage",
  network_configuration: "network",
  startup_configuration: "startup",
  backup_configuration: "backup",
  review: "review",
  installation_validation: "applying",
  completed: "success",
  failed: "review",
};

export const STEP_TO_STATE: Record<InstallationWizardStep, InstallationState> = {
  welcome: "not_started",
  language: "language_selection",
  administrator: "administrator_creation",
  instance: "instance_configuration",
  storage: "storage_configuration",
  network: "network_configuration",
  startup: "startup_configuration",
  backup: "backup_configuration",
  review: "review",
  applying: "installation_validation",
  success: "completed",
};

export const STATE_FLOW: InstallationState[] = [
  "not_started",
  "language_selection",
  "administrator_creation",
  "instance_configuration",
  "storage_configuration",
  "network_configuration",
  "startup_configuration",
  "backup_configuration",
  "review",
  "installation_validation",
  "completed",
];

export function stateIndex(state: InstallationState): number {
  // A failed apply sits at the review position: it is past every wizard step, not before them.
  return STATE_FLOW.indexOf(state === "failed" ? "review" : state);
}

export function previousWizardState(state: InstallationState): InstallationState | null {
  if (state === "failed") return "backup_configuration";
  const index = stateIndex(state);
  if (index <= 0) return null;
  return STATE_FLOW[index - 1] ?? null;
}

export function canAdvanceTo(current: InstallationState, target: InstallationState): boolean {
  if (current === "failed") return target === STATE_FLOW[stateIndex("review")];
  if (current === "completed") return false;
  const currentIdx = stateIndex(current);
  const targetIdx = stateIndex(target);
  return targetIdx === currentIdx + 1 || target === current;
}

export function wizardMeta(state: InstallationState, completedSteps: InstallationWizardStep[]) {
  const currentStep = STATE_TO_STEP[state];
  const stepIndex = WIZARD_STEP_ORDER.indexOf(currentStep);
  return {
    currentStep,
    stepIndex: Math.max(stepIndex, 0),
    totalSteps: WIZARD_STEP_ORDER.length - 2,
    completedSteps,
  };
}
