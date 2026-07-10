import { useState } from "react";
import type { ChannelType } from "@orrbit/shared";
import { useChatStore } from "../../store/chat.js";
import { Modal } from "../ui/Modal.js";
import { Input } from "../ui/Input.js";
import { Button } from "../ui/Button.js";
import { cn } from "../../lib/cn.js";

export function CreateChannelModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const createChannel = useChatStore((s) => s.createChannel);
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");
  const [type, setType] = useState<ChannelType>("public");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setName("");
    setTopic("");
    setType("public");
    setError(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const submit = async () => {
    const normalized = name.trim().toLowerCase().replace(/\s+/g, "-");
    if (!normalized) {
      setError("Channel name is required");
      return;
    }
    setSubmitting(true);
    setError(null);
    const channel = await createChannel({
      name: normalized,
      topic: topic.trim() || null,
      type,
    });
    setSubmitting(false);
    if (channel) handleClose();
    else setError("Could not create channel. Name may already be taken.");
  };

  return (
    <Modal
      open={open}
      title="Create a channel"
      onClose={handleClose}
      footer={
        <>
          <Button variant="ghost" onClick={handleClose}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} loading={submitting}>
            Create
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input
          id="channel-name"
          label="Name"
          placeholder="marketing"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={error ?? undefined}
          autoFocus
        />
        <Input
          id="channel-topic"
          label="Topic (optional)"
          placeholder="What's this channel about?"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
        />
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-content-muted">Visibility</span>
          <div className="grid grid-cols-2 gap-2">
            {(["public", "private"] as ChannelType[]).map((option) => (
              <button
                key={option}
                onClick={() => setType(option)}
                className={cn(
                  "rounded-md border px-3 py-2 text-left text-sm transition-colors",
                  type === option
                    ? "border-brand bg-brand-muted text-content"
                    : "border-border text-content-muted hover:border-content-faint",
                )}
              >
                <div className="font-medium capitalize">
                  {option === "private" ? "🔒 Private" : "# Public"}
                </div>
                <div className="text-xs text-content-faint">
                  {option === "private" ? "Invite only" : "Everyone in the workspace"}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
