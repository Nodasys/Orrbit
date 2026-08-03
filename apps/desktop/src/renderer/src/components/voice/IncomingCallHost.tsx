import { useVoiceStore } from "../../store/voice.js";
import { Icon } from "../ui/Icons.js";

export function IncomingCallHost() {
  const call = useVoiceStore((state) => state.incomingCall);
  const accept = useVoiceStore((state) => state.acceptCall);
  const decline = useVoiceStore((state) => state.declineCall);
  if (!call) return null;
  return (
    <section
      role="dialog"
      aria-label="Incoming call"
      className="absolute right-4 top-14 z-[70] w-80 rounded-xl border border-brand/40 bg-bg-panel p-4 shadow-2xl"
    >
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-brand/15 text-brand">
          <Icon name={call.mode === "VIDEO" ? "video" : "phone"} size={19} />
        </div>
        <div>
          <p className="text-sm font-semibold text-content">
            Incoming {call.mode === "VIDEO" ? "video" : "voice"} call
          </p>
          <p className="text-[10px] text-content-faint">
            Microphone and camera stay off until you enable them.
          </p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => void decline(call.id)}
          className="rounded-lg border border-border px-3 py-2 text-xs text-content-muted hover:bg-bg-hover"
        >
          Decline
        </button>
        <button
          type="button"
          onClick={() => void accept(call, "Private call")}
          className="rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white hover:brightness-110"
        >
          Accept
        </button>
      </div>
    </section>
  );
}
