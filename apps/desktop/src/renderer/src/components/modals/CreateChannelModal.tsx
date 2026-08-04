import type { ChannelKind, ChannelType } from "@orrbit/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { useChatStore } from "../../store/chat.js";
import { Button } from "../ui/Button.js";
import { ChannelIcon } from "../ui/ChannelIcon.js";
import { Input } from "../ui/Input.js";
import { Modal } from "../ui/Modal.js";

export function CreateChannelModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const createChannel = useChatStore((s) => s.createChannel);
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");
  const [type, setType] = useState<ChannelType>("public");
  const [kind, setKind] = useState<ChannelKind>("TEXT");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setName("");
    setTopic("");
    setType("public");
    setKind("TEXT");
    setError(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const submit = async () => {
    const normalized = name.trim().toLowerCase().replace(/\s+/g, "-");
    if (!normalized) {
      setError(t("modals.createChannel.nameRequired"));
      return;
    }
    setSubmitting(true);
    setError(null);
    const channel = await createChannel({
      name: normalized,
      topic: topic.trim() || null,
      type,
      kind,
      position: 0,
      voiceBitrate: 64_000,
      videoEnabled: true,
      screenShareEnabled: true,
    });
    setSubmitting(false);
    if (channel) handleClose();
    else setError(t("modals.createChannel.errorCreate"));
  };

  return (
    <Modal
      open={open}
      title={t("modals.createChannel.title")}
      onClose={handleClose}
      footer={
        <>
          <Button variant="ghost" onClick={handleClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={() => void submit()} loading={submitting}>
            {t("modals.createChannel.submit")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Channel kind">
          {(["TEXT", "VOICE"] as ChannelKind[]).map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={kind === option}
              onClick={() => setKind(option)}
              className={cn(
                "rounded-md border px-3 py-2 text-left text-sm",
                kind === option
                  ? "border-brand bg-selected text-selected-fg"
                  : "border-border text-content-muted hover:border-content-faint",
              )}
            >
              <div className="flex items-center gap-2">
                <ChannelIcon kind={option} size={16} />
                <span className="font-medium">{option === "TEXT" ? "Text Channel" : "Voice Channel"}</span>
              </div>
            </button>
          ))}
        </div>
        <Input
          id="channel-name"
          label={t("modals.createChannel.name")}
          placeholder={t("modals.createChannel.namePlaceholder")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={error ?? undefined}
          autoFocus
        />
        <Input
          id="channel-topic"
          label={t("modals.createChannel.topic")}
          placeholder={t("modals.createChannel.topicPlaceholder")}
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
        />
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-content-muted">
            {t("modals.createChannel.visibility")}
          </span>
          <div className="grid grid-cols-2 gap-2">
            {(["public", "private"] as ChannelType[]).map((option) => (
              <button
                key={option}
                onClick={() => setType(option)}
                className={cn(
                  "rounded-md border px-3 py-2 text-left text-sm transition-colors",
                  type === option
                    ? "border-brand bg-selected text-selected-fg"
                    : "border-border text-content-muted hover:border-content-faint",
                )}
              >
                <div className="font-medium capitalize">
                  {option === "private"
                    ? t("modals.createChannel.privateLabel")
                    : `# ${t("modals.createChannel.publicLabel")}`}
                </div>
                <div className="text-xs text-content-faint">
                  {option === "private"
                    ? t("modals.createChannel.privateHint")
                    : t("modals.createChannel.publicHint")}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
