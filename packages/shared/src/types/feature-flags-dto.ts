import type { ClientCapability } from "../constants/compatibility.js";

export interface FeatureFlagSnapshotDTO {
  revision: string;
  issuedAt: string;
  expiresAt: string;
  flags: Record<string, boolean>;
  reasons: Record<string, string>;
  requiredCapabilities: Partial<Record<string, ClientCapability[]>>;
}

export interface FeatureFlagDefinitionDTO {
  id: string;
  description: string;
  owner: string;
  defaultValue: boolean;
  safeFallback: boolean;
  scope: string;
  rules: unknown[];
  expiresAt: string | null;
  reviewAt: string | null;
  createdAt: string;
  updatedAt: string;
}
