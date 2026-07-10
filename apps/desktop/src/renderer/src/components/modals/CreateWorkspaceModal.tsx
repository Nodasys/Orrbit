import { useState } from "react";
import { useTranslation } from "react-i18next";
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
  const { t } = useTranslation();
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
      setError(t("modals.createWorkspace.nameRequired"));
      return;
    }
    setSubmitting(true);
    setError(null);
    const workspace = await createWorkspace(name.trim());
    setSubmitting(false);
    if (workspace) handleClose();
    else setError(t("modals.createWorkspace.errorCreate"));
  };

  return (
    <Modal
      open={open}
      title={t("modals.createWorkspace.title")}
      onClose={handleClose}
      footer={
        <>
          <Button variant="ghost" onClick={handleClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={() => void submit()} loading={submitting}>
            {t("modals.createWorkspace.submit")}
          </Button>
        </>
      }
    >
      <Input
        id="workspace-name"
        label={t("modals.createWorkspace.name")}
        placeholder={t("modals.createWorkspace.namePlaceholder")}
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={error ?? undefined}
        autoFocus
        onKeyDown={(e) => {
          if (e.key === "Enter") void submit();
        }}
      />
      <p className="mt-3 text-xs text-content-faint">
        {t("modals.createWorkspace.autoGeneralHint")}
      </p>
    </Modal>
  );
}
