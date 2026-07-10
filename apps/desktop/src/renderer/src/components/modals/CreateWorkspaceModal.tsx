import { useState } from "react";
import { useChatStore } from "../../store/chat.js";
import { Modal } from "../ui/Modal.js";
import { Input } from "../ui/Input.js";
import { Button } from "../ui/Button.js";

export function CreateWorkspaceModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const createWorkspace = useChatStore((s) => s.createWorkspace);
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => {
    setName("");
    setError(null);
    onClose();
  };

  const submit = async () => {
    if (!name.trim()) {
      setError("Workspace name is required");
      return;
    }
    setSubmitting(true);
    setError(null);
    const workspace = await createWorkspace(name.trim());
    setSubmitting(false);
    if (workspace) handleClose();
    else setError("Could not create workspace.");
  };

  return (
    <Modal
      open={open}
      title="Create a workspace"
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
      <Input
        id="workspace-name"
        label="Workspace name"
        placeholder="Acme Inc."
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={error ?? undefined}
        autoFocus
        onKeyDown={(e) => {
          if (e.key === "Enter") void submit();
        }}
      />
      <p className="mt-3 text-xs text-content-faint">
        A #general channel will be created automatically. You&apos;ll be the owner.
      </p>
    </Modal>
  );
}
