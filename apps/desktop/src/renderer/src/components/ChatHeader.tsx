import type { ChannelDTO } from "@orrbit/shared";
import { useUiStore } from "../store/ui.js";
import { Icon } from "./ui/Icons.js";

export function ChatHeader({ channel }: { channel: ChannelDTO }) {
  const rightPanelOpen = useUiStore((state) => state.isRightPanelOpen);
  const setRightPanelOpen = useUiStore((state) => state.setRightPanelOpen);

  return (
    <div className="app-drag flex h-11 shrink-0 items-center gap-2 border-b border-border px-3">
      <Icon
        name={channel.type === "private" ? "lock" : "hash"}
        size={14}
        className="text-brand"
      />
      <h2 className="text-xs font-semibold text-content">{channel.name}</h2>
      {channel.topic && (
        <>
          <span className="text-content-faint">·</span>
          <p className="min-w-0 flex-1 truncate text-[11px] text-content-muted">{channel.topic}</p>
        </>
      )}
      <button
        title={rightPanelOpen ? "Hide details" : "Show details"}
        onClick={() => setRightPanelOpen(!rightPanelOpen)}
        className="app-no-drag ml-auto rounded-md border border-border p-1.5 text-content-faint hover:bg-bg-hover hover:text-content xl:hidden"
      >
        <Icon name="menu" size={14} />
      </button>
    </div>
  );
}
