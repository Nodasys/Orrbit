import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api.js";
import { getUserFacingErrorMessage } from "../../lib/user-facing-error.js";
import { useChatStore } from "../../store/chat.js";
import { Button } from "../ui/Button.js";
import { Input } from "../ui/Input.js";
import { Modal } from "../ui/Modal.js";

function extractInviteToken(raw: string): string {
  const trimmed = raw.trim();
  try {
    const url = new URL(trimmed);
    const parts = url.pathname.split("/").filter(Boolean);
    const idx = parts.findIndex(
      (part) => part === "invite" || part === "invitation" || part === "invitations",
    );
    if (idx >= 0) {
      const code = parts[idx + 1];
      if (code) return decodeURIComponent(code);
    }
  } catch {
    // Not a URL — treat the whole string as a token/code.
  }
  return trimmed;
}

export function JoinWorkspaceModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const loadWorkspaces = useChatStore((s) => s.loadWorkspaces);
  const selectWorkspace = useChatStore((s) => s.selectWorkspace);
  const [value, setValue] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => {
    setValue("");
    setError(null);
    onClose();
  };

  const submit = async () => {
    const token = extractInviteToken(value);
    if (!token) {
      setError(t("modals.joinWorkspace.tokenRequired"));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await api.acceptInvitation(token);
      await loadWorkspaces();
      await selectWorkspace(result.workspaceId);
      handleClose();
    } catch (err) {
      setError(getUserFacingErrorMessage(err, "invitation"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t("modals.joinWorkspace.title")}
      onClose={handleClose}
      footer={
        <>
          <Button variant="ghost" onClick={handleClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={() => void submit()} loading={submitting}>
            {t("modals.joinWorkspace.submit")}
          </Button>
        </>
      }
    >
      <Input
        id="workspace-invite"
        label={t("modals.joinWorkspace.token")}
        placeholder={t("modals.joinWorkspace.tokenPlaceholder")}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        error={error ?? undefined}
        autoFocus
        onKeyDown={(e) => {
          if (e.key === "Enter") void submit();
        }}
      />
      <p className="mt-3 text-xs text-content-faint">{t("modals.joinWorkspace.hint")}</p>
    </Modal>
  );
}
