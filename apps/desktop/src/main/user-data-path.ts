/**
 * Development and packaged builds must never share a userData directory:
 * shared state let `electron-vite dev` sessions persist a localhost instance
 * into the packaged app's instance-connection.json (the 0.1.4 localhost
 * startup-loop bug). Pure module so the rule stays unit-testable.
 */
export function resolveUserDataDirectoryName(packaged: boolean): string {
  return packaged ? "Orrbit" : "Orrbit-Dev";
}
