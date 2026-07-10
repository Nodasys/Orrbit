import { useState } from "react";
import { useChatStore } from "../store/chat.js";
import { cn, colorFromString, initials } from "../lib/cn.js";
import { CreateWorkspaceModal } from "./modals/CreateWorkspaceModal.js";

export function WorkspaceSidebar() {
  const workspaces = useChatStore((s) => s.workspaces);
  const activeId = useChatStore((s) => s.activeWorkspaceId);
  const selectWorkspace = useChatStore((s) => s.selectWorkspace);
  const [createOpen, setCreateOpen] = useState(false);

  return (
    <div className="flex h-full w-[68px] flex-col items-center gap-2 border-r border-border bg-bg py-3">
      <div className="app-drag h-2 w-full" />
      {workspaces.map((ws) => {
        const active = ws.id === activeId;
        return (
          <button
            key={ws.id}
            onClick={() => void selectWorkspace(ws.id)}
            title={ws.name}
            className={cn(
              "app-no-drag relative flex h-11 w-11 items-center justify-center rounded-2xl text-sm font-semibold text-white transition-all",
              active ? "rounded-xl" : "hover:rounded-xl",
            )}
            style={{ backgroundColor: colorFromString(ws.name) }}
          >
            {initials(ws.name)}
            {active && (
              <span className="absolute -left-3 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r bg-content" />
            )}
          </button>
        );
      })}

      <button
        onClick={() => setCreateOpen(true)}
        title="Create workspace"
        className="app-no-drag flex h-11 w-11 items-center justify-center rounded-2xl border border-dashed border-border text-lg text-content-muted transition-colors hover:rounded-xl hover:border-brand hover:text-brand"
      >
        +
      </button>

      <CreateWorkspaceModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}
