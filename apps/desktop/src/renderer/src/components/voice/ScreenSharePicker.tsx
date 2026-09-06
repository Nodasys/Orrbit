import { useEffect, useState } from "react";
import { useVoiceStore } from "../../store/voice.js";
import { Button } from "../ui/Button.js";
import { Modal } from "../ui/Modal.js";

export function ScreenSharePicker() {
  const open = useVoiceStore((state) => state.displaySourcePickerOpen);
  const loading = useVoiceStore((state) => state.displaySourcePickerLoading);
  const selecting = useVoiceStore((state) => state.displaySourceSelecting);
  const sources = useVoiceStore((state) => state.displaySources);
  const replacing = useVoiceStore((state) => state.session.screenShareEnabled);
  const audioRequested = useVoiceStore((state) => state.session.screenShare.audioRequested);
  const select = useVoiceStore((state) => state.selectDisplaySource);
  const cancel = useVoiceStore((state) => state.cancelDisplaySourcePicker);
  const [shareAudio, setShareAudio] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const screens = sources.filter((source) => source.kind === "screen");
  const windows = sources.filter((source) => source.kind === "window");

  useEffect(() => {
    if (!open) {
      setSelectedId(null);
      return;
    }
    setShareAudio(replacing ? audioRequested : false);
  }, [open, replacing, audioRequested]);

  const start = () => {
    if (!selectedId || selecting) return;
    void select(selectedId, shareAudio);
  };

  return (
    <Modal
      open={open}
      title={replacing ? "Change screen or window" : "Share your screen"}
      onClose={() => {
        if (!selecting) {
          setSelectedId(null);
          cancel();
        }
      }}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          {window.orrbit.platform === "win32" && !loading ? (
            <label className="flex items-center gap-2 text-sm text-content-muted">
              <input
                type="checkbox"
                checked={shareAudio}
                disabled={selecting}
                onChange={(event) => setShareAudio(event.target.checked)}
              />
              Share system audio
            </label>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                setSelectedId(null);
                cancel();
              }}
              disabled={selecting}
            >
              Cancel
            </Button>
            <Button onClick={start} disabled={!selectedId || selecting || loading}>
              {selecting ? (replacing ? "Switching…" : "Starting…") : replacing ? "Switch" : "Share"}
            </Button>
          </div>
        </div>
      }
    >
      {loading ? (
        <p className="py-8 text-center text-sm text-content-muted">Finding screens and windows…</p>
      ) : sources.length === 0 ? (
        <p className="py-8 text-center text-sm text-content-muted">
          No screens or windows are available to share.
        </p>
      ) : (
        <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
          {screens.length > 0 && (
            <SourceGroup
              title="Screens"
              sources={screens}
              selectedId={selectedId}
              disabled={selecting}
              onSelect={setSelectedId}
            />
          )}
          {windows.length > 0 && (
            <SourceGroup
              title="Windows"
              sources={windows}
              selectedId={selectedId}
              disabled={selecting}
              onSelect={setSelectedId}
            />
          )}
        </div>
      )}
    </Modal>
  );
}

function SourceGroup({
  title,
  sources,
  selectedId,
  disabled,
  onSelect,
}: {
  title: string;
  sources: Array<{
    id: string;
    name: string;
    kind: "screen" | "window";
    thumbnail: string;
    appIcon: string | null;
  }>;
  selectedId: string | null;
  disabled: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <div>
      <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-content-faint">
        {title}
      </p>
      <div className="grid grid-cols-2 gap-3">
        {sources.map((source) => {
          const selected = selectedId === source.id;
          return (
            <button
              key={source.id}
              type="button"
              disabled={disabled}
              onClick={() => onSelect(source.id)}
              aria-pressed={selected}
              aria-label={`Share ${source.kind} ${source.name}`}
              className={`overflow-hidden rounded-lg border text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-60 ${
                selected
                  ? "border-brand bg-brand/10"
                  : "border-border bg-bg-raised hover:border-brand/60"
              }`}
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
          );
        })}
      </div>
    </div>
  );
}
