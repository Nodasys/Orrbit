export type RegistrationPolicyDTO =
  | "open"
  | "invitation_only"
  | "approval_required"
  | "disabled";

export interface InstanceBootstrapDTO {
  product: string;
  instanceId: string;
  instanceName: string | null;
  configured: boolean;
  setupAllowed: boolean;
  version: string;
  compatibilityVersion: number;
  registrationPolicy: RegistrationPolicyDTO;
  emailVerificationAvailable: boolean;
  passwordRecoveryAvailable: boolean;
  compatibility?: CompatibilityDTO;
}
import type { CompatibilityDTO } from "../constants/compatibility.js";
