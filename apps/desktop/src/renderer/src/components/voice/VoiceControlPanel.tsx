import { useRef, useState } from "react";
import { useVoiceStore } from "../../store/voice.js";
import { AnchoredPopover } from "../ui/AnchoredPopover.js";
import { Icon } from "../ui/Icons.js";
import { ScreenSharePicker } from "./ScreenSharePicker.js";

export function VoiceControlPanel() {
  const session = useVoiceStore((state) => state.session);
  const setMuted = useVoiceStore((state) => state.setMuted);
  const setDeafened = useVoiceStore((state) => state.setDeafened);
  const setCamera = useVoiceStore((state) => state.setCamera);
  const openScreenSharePicker = useVoiceStore((state) => state.openScreenSharePicker);
  const stopScreenShare = useVoiceStore((state) => state.setScreenShare);
  const leave = useVoiceStore((state) => state.leave);
  const error = useVoiceStore((state) => state.error);
  const screenPhase = session.screenShare.phase;
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const shareButtonRef = useRef<HTMLButtonElement>(null);

  if (session.state === "disconnected" || !session.title) return null;

  const shareBusy = screenPhase === "starting" || screenPhase === "stopping";
  const sharing = session.screenShareEnabled || screenPhase === "publishing";

  const controls = [
    {
      label: session.selfMuted ? "Unmute microphone" : "Mute microphone",
      icon: session.selfMuted ? "micOff" : "mic",
      active: !session.selfMuted,
      disabled: false,
      action: () => setMuted(!session.selfMuted),
    },
    {
      label: session.selfDeafened ? "Undeafen" : "Deafen",
      icon: "headphones",
      active: session.selfDeafened,
      disabled: false,
      action: () => setDeafened(!session.selfDeafened),
    },
    {
      label: session.cameraEnabled ? "Stop camera" : "Start camera",
      icon: "video",
      active: session.cameraEnabled,
      disabled: false,
      action: () => setCamera(!session.cameraEnabled),
    },
  ] as const;

  const onShareClick = () => {
    if (shareBusy) return;
    if (!sharing) {
      setShareMenuOpen(false);
      void openScreenSharePicker();
      return;
    }
    setShareMenuOpen((open) => !open);
  };

  return (
    <>
      <aside
        className="absolute bottom-3 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-border bg-bg-panel/95 px-3 py-2 shadow-2xl backdrop-blur"
        aria-label="Voice controls"
      >
        {error && (
          <p
            role="alert"
            className="absolute bottom-full mb-2 max-w-sm rounded-lg border border-danger/40 bg-bg-panel px-3 py-2 text-xs text-danger-fg shadow-xl"
          >
            {error}
          </p>
        )}
        <div className="mr-2 min-w-28">
          <p className="max-w-36 truncate text-[11px] font-semibold text-content">
            {session.title}
          </p>
          <p className="text-[9px] capitalize text-content-faint">{session.state}</p>
        </div>
        {controls.map((control) => (
          <button
            key={control.label}
            type="button"
            title={control.label}
            aria-label={control.label}
            aria-pressed={control.active}
            disabled={control.disabled}
            onClick={() => void control.action()}
            className={`flex h-8 w-8 items-center justify-center rounded-lg border disabled:opacity-50 ${
              control.active
                ? "border-brand/40 bg-brand/15 text-brand"
                : "border-border bg-bg-raised text-content-muted hover:text-content"
            }`}
          >
            <Icon name={control.icon} size={15} />
          </button>
        ))}
        <button
          ref={shareButtonRef}
          type="button"
          title={
            shareBusy
              ? "Screen share…"
              : sharing
                ? "Screen sharing options"
                : "Share screen"
          }
          aria-label={
            shareBusy
              ? "Screen share…"
              : sharing
                ? "Screen sharing options"
                : "Share screen"
          }
          aria-haspopup={sharing ? "menu" : undefined}
          aria-expanded={sharing ? shareMenuOpen : undefined}
          aria-pressed={sharing}
          disabled={shareBusy}
          onClick={onShareClick}
          className={`flex h-8 w-8 items-center justify-center rounded-lg border disabled:opacity-50 ${
            sharing
              ? "border-brand/40 bg-brand/15 text-brand"
              : "border-border bg-bg-raised text-content-muted hover:text-content"
          }`}
        >
          <Icon name="screen" size={15} />
        </button>
        <AnchoredPopover
          open={shareMenuOpen && sharing}
          onClose={() => setShareMenuOpen(false)}
          anchorRef={shareButtonRef}
          preferredSide="top"
          align="center"
          className="min-w-[200px] p-1"
          aria-label="Screen sharing options"
        >
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm text-content-muted hover:bg-bg-hover hover:text-content"
            onClick={() => {
              setShareMenuOpen(false);
              void openScreenSharePicker();
            }}
          >
            Change screen or window
          </button>
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm text-danger hover:bg-danger/10"
            onClick={() => {
              setShareMenuOpen(false);
              void stopScreenShare(false);
            }}
          >
            Stop sharing
          </button>
        </AnchoredPopover>
        <button
          type="button"
          title="Disconnect"
          aria-label="Disconnect from voice"
          onClick={() => void leave()}
          className="flex h-8 w-8 items-center justify-center rounded-lg bg-danger text-white hover:brightness-110"
        >
          <Icon name="phoneOff" size={15} />
        </button>
      </aside>
      <ScreenSharePicker />
    </>
  );
}
