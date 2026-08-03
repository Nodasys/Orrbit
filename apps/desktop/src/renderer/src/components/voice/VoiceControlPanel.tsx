import { useVoiceStore } from "../../store/voice.js";
import { Icon } from "../ui/Icons.js";
import { ScreenSharePicker } from "./ScreenSharePicker.js";

export function VoiceControlPanel() {
  const session = useVoiceStore((state) => state.session);
  const setMuted = useVoiceStore((state) => state.setMuted);
  const setDeafened = useVoiceStore((state) => state.setDeafened);
  const setCamera = useVoiceStore((state) => state.setCamera);
  const setScreen = useVoiceStore((state) => state.setScreenShare);
  const leave = useVoiceStore((state) => state.leave);
  const error = useVoiceStore((state) => state.error);
  if (session.state === "disconnected" || !session.title) return null;

  const controls = [
    {
      label: session.selfMuted ? "Unmute microphone" : "Mute microphone",
      icon: session.selfMuted ? "micOff" : "mic",
      active: !session.selfMuted,
      action: () => setMuted(!session.selfMuted),
    },
    {
      label: session.selfDeafened ? "Undeafen" : "Deafen",
      icon: "headphones",
      active: session.selfDeafened,
      action: () => setDeafened(!session.selfDeafened),
    },
    {
      label: session.cameraEnabled ? "Stop camera" : "Start camera",
      icon: "video",
      active: session.cameraEnabled,
      action: () => setCamera(!session.cameraEnabled),
    },
    {
      label: session.screenShareEnabled ? "Stop sharing" : "Share screen",
      icon: "screen",
      active: session.screenShareEnabled,
      action: () => setScreen(!session.screenShareEnabled),
    },
  ] as const;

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
            onClick={() => void control.action()}
            className={`flex h-8 w-8 items-center justify-center rounded-lg border ${
              control.active
                ? "border-brand/40 bg-brand/15 text-brand"
                : "border-border bg-bg-raised text-content-muted hover:text-content"
            }`}
          >
            <Icon name={control.icon} size={15} />
          </button>
        ))}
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
