/**
 * Hosting-mode legal responsibility helpers.
 * Publisher placeholders — do not invent final company data.
 */

export type HostingMode = "central" | "self-hosted" | "unknown";

export interface InstanceLegalConfig {
  operatorName: string | null;
  legalContact: string | null;
  privacyPolicyUrl: string | null;
  termsUrl: string | null;
  acceptableUseUrl: string | null;
  jurisdiction: string | null;
  customNotice: string | null;
  dataRetentionSummary: string | null;
}

export const PUBLISHER_PLACEHOLDERS = {
  name: "Kevin GREGOIRE - Nodasys",
  copyright: `© ${new Date().getFullYear()} Kevin GREGOIRE - Nodasys`,
  contact: "kevin.gregoire@nodasys.com",
  softwareLicense: "Proprietary / source-available — see repository LICENSE",
} as const;

const SAFE_URL = /^https:\/\/[^\s<>"]+$/i;

export function isSafeLegalUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && SAFE_URL.test(url);
  } catch {
    return false;
  }
}

export function sanitizeLegalText(value: string, max = 2000): string {
  return value.replace(/[<>]/g, "").trim().slice(0, max);
}

export function detectHostingMode(input: {
  isLocal?: boolean | null;
  cloudHostingEnabled?: boolean;
}): HostingMode {
  if (input.cloudHostingEnabled) return "central";
  if (input.isLocal === true) return "self-hosted";
  if (input.isLocal === false) return "central";
  return "unknown";
}

export function hostingResponsibilityCopy(mode: HostingMode, operatorName?: string | null): string {
  if (mode === "self-hosted") {
    const who = operatorName?.trim() || "its operator";
    return `This instance is independently hosted. ${who} is responsible for instance data, moderation, retention, and local policies.`;
  }
  if (mode === "central") {
    return "This service is operated by the central Orrbit hosting provider. See the Privacy policy and Terms for how service data is handled.";
  }
  return "Hosting responsibility depends on whether this instance is self-hosted or provided as a central service.";
}

export function emptyInstanceLegalConfig(): InstanceLegalConfig {
  return {
    operatorName: null,
    legalContact: null,
    privacyPolicyUrl: null,
    termsUrl: null,
    acceptableUseUrl: null,
    jurisdiction: null,
    customNotice: null,
    dataRetentionSummary: null,
  };
}
