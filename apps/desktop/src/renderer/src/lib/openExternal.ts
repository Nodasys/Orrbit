import { isSafeExternalUrl } from "@orrbit/shared";

export async function openExternalUrl(url: string): Promise<boolean> {
  if (!isSafeExternalUrl(url)) return false;
  const result = await window.orrbit.shell.openExternalUrl(url);
  return result.ok;
}
