import { ForbiddenError } from "./errors.js";
import { env } from "../config/env.js";
import { hasPermission, loadInstanceAuthSubject } from "./instance-authorization.js";
import { INSTANCE_PERMISSIONS } from "@orrbit/shared";

/** Instance/server update management — not desktop application updates. */
export async function requireUpdateAdministrator(userId: string): Promise<void> {
  if (await isUpdateAdministrator(userId)) return;
  throw new ForbiddenError("You do not have permission to manage instance updates");
}

export async function isUpdateAdministrator(userId: string): Promise<boolean> {
  if (env.ORRBIT_UPDATE_ADMIN_USER_IDS.includes(userId)) return true;
  const subject = await loadInstanceAuthSubject(userId);
  return hasPermission(subject, INSTANCE_PERMISSIONS.MANAGE_UPDATES);
}
