import type { UpdateChannel, UpdateManifest } from "@orrbit/shared";

export interface ManifestProvider {
  readonly source: string;
  fetchManifest(channel: UpdateChannel): Promise<UpdateManifest | null>;
}
