export interface InstanceBootstrapDTO {
  product: string;
  instanceId: string;
  instanceName: string | null;
  configured: boolean;
  setupAllowed: boolean;
  version: string;
  compatibilityVersion: number;
}
