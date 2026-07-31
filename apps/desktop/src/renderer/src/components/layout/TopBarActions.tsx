import { NotificationBell } from "../notifications/NotificationCenter.js";
import { DesktopUpdateIndicator } from "../updates/DesktopUpdateHost.js";

export function TopBarActions() {
  return (
    <div className="flex shrink-0 items-center gap-1">
      <DesktopUpdateIndicator />
      <NotificationBell />
    </div>
  );
}
