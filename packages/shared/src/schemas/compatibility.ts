import { z } from "zod";
import {
  CLIENT_CAPABILITIES,
  ORRBIT_API_COMPATIBILITY_VERSION,
  ORRBIT_LOCAL_DATA_SCHEMA_VERSION,
} from "../constants/compatibility.js";

const capabilityValues = Object.values(CLIENT_CAPABILITIES) as [string, ...string[]];

export const clientCompatibilitySchema = z
  .object({
    clientVersion: z.string().trim().min(1).max(40),
    platform: z.string().trim().min(1).max(40).default("unknown"),
    channel: z.enum(["stable", "beta", "internal"]).default("stable"),
    apiContractVersion: z
      .number()
      .int()
      .positive()
      .max(10_000)
      .default(ORRBIT_API_COMPATIBILITY_VERSION),
    localDataSchemaVersion: z
      .number()
      .int()
      .positive()
      .max(10_000)
      .default(ORRBIT_LOCAL_DATA_SCHEMA_VERSION),
    capabilities: z.array(z.enum(capabilityValues)).max(capabilityValues.length),
  })
  .strict();

export type ClientCompatibilityInput = z.infer<typeof clientCompatibilitySchema>;
