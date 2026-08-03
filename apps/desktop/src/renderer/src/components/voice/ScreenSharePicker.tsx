import { useState } from "react";
import { useVoiceStore } from "../../store/voice.js";
import { Button } from "../ui/Button.js";
import { Modal } from "../ui/Modal.js";

export function ScreenSharePicker() {
  const [shareAudio, setShareAudio] = useState(false);
  const open = useVoiceStore((state) => state.displaySourcePickerOpen);
  const loading = useVoiceStore((state) => state.displaySourcePickerLoading);
  const selecting = useVoiceStore((state) => state.displaySourceSelecting);
  const sources = useVoiceStore((state) => state.displaySources);
  const select = useVoiceStore((state) => state.selectDisplaySource);
  const cancel = useVoiceStore((state) => state.cancelDisplaySourcePicker);

  return (
    <Modal
      open={open}
      title="Share your screen"
      onClose={cancel}
      footer={
        <Button variant="ghost" onClick={cancel} disabled={selecting}>
          Cancel
        </Button>
      }
    >
      {loading ? (
        <p className="py-8 text-center text-sm text-content-muted">Finding screens and windows…</p>
      ) : (
        <div className="grid max-h-[60vh] grid-cols-2 gap-3 overflow-y-auto pr-1">
          {sources.map((source) => (
            <button
              key={source.id}
              type="button"
              disabled={selecting}
              onClick={() => void select(source.id, shareAudio)}
              aria-label={`Share ${source.kind} ${source.name}`}
              className="overflow-hidden rounded-lg border border-border bg-bg-raised text-left transition hover:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-60"
            >
              <img
                src={source.thumbnail}
                alt=""
                className="aspect-video w-full bg-black object-contain"
              />
              <span className="flex items-center gap-2 px-2 py-2">
                {source.appIcon && <img src={source.appIcon} alt="" className="h-4 w-4 shrink-0" />}
                <span className="min-w-0">
                  <span className="block truncate text-xs font-medium text-content">
                    {source.name}
                  </span>
                  <span className="block text-[10px] capitalize text-content-faint">
                    {source.kind}
                  </span>
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
      {window.orrbit.platform === "win32" && !loading && (
        <label className="mt-4 flex items-center gap-2 text-sm text-content-muted">
          <input
            type="checkbox"
            checked={shareAudio}
            disabled={selecting}
            onChange={(event) => setShareAudio(event.target.checked)}
          />
          Share system audio
        </label>
      )}
    </Modal>
  );
}
