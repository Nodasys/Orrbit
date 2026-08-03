import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { selectFieldClass } from "../../lib/fieldStyles.js";
import { Button } from "../ui/Button.js";
import { Input } from "../ui/Input.js";
import { Modal } from "../ui/Modal.js";

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive,
  loading,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();

  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            {cancelLabel ?? t("common.cancel")}
          </Button>
          <Button
            variant={destructive ? "danger" : "primary"}
            loading={loading}
            onClick={() => void onConfirm()}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {description && <p className="text-sm leading-5 text-content-muted">{description}</p>}
    </Modal>
  );
}

export function WorkspaceSettingsModal({
  open,
  initialName,
  initialDescription,
  onClose,
  onSave,
}: {
  open: boolean;
  initialName: string;
  initialDescription: string;
  onClose: () => void;
  onSave: (input: { name: string; description: string | null }) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(initialName);
    setDescription(initialDescription);
    setError(null);
  }, [open, initialName, initialDescription]);

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t("contextMenus.workspaceNameRequired"));
      return;
    }
    setSubmitting(true);
    setError(null);
    const ok = await onSave({
      name: trimmed,
      description: description.trim() ? description.trim() : null,
    });
    setSubmitting(false);
    if (ok) onClose();
    else setError(t("contextMenus.saveFailed"));
  };

  return (
    <Modal
      open={open}
      title={t("contextMenus.editWorkspace")}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button loading={submitting} onClick={() => void submit()}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Input
          id="workspace-name"
          label={t("contextMenus.workspaceName")}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={error ?? undefined}
        />
        <Input
          id="workspace-description"
          label={t("contextMenus.workspaceDescription")}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>
    </Modal>
  );
}

export function ChannelSettingsModal({
  open,
  initialName,
  initialTopic,
  initialType,
  onClose,
  onSave,
}: {
  open: boolean;
  initialName: string;
  initialTopic: string;
  initialType: "public" | "private";
  onClose: () => void;
  onSave: (input: {
    name: string;
    topic: string | null;
    type: "public" | "private";
  }) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(initialName);
  const [topic, setTopic] = useState(initialTopic);
  const [type, setType] = useState<"public" | "private">(initialType);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(initialName);
    setTopic(initialTopic);
    setType(initialType);
    setError(null);
  }, [open, initialName, initialTopic, initialType]);

  const submit = async () => {
    const normalized = name.trim().toLowerCase().replace(/\s+/g, "-");
    if (!/^[a-z0-9-_]{2,32}$/.test(normalized)) {
      setError(t("contextMenus.channelNameInvalid"));
      return;
    }
    setSubmitting(true);
    setError(null);
    const ok = await onSave({
      name: normalized,
      topic: topic.trim() ? topic.trim() : null,
      type,
    });
    setSubmitting(false);
    if (ok) onClose();
    else setError(t("contextMenus.saveFailed"));
  };

  return (
    <Modal
      open={open}
      title={t("contextMenus.editChannel")}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button loading={submitting} onClick={() => void submit()}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Input
          id="channel-edit-name"
          label={t("contextMenus.channelName")}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={error ?? undefined}
        />
        <Input
          id="channel-edit-topic"
          label={t("contextMenus.channelDescription")}
          value={topic}
          onChange={(event) => setTopic(event.target.value)}
        />
        <label className="block text-xs font-medium text-content-muted">
          {t("modals.createChannel.visibility")}
          <select
            value={type}
            onChange={(event) => setType(event.target.value as "public" | "private")}
            className={cn(selectFieldClass, "mt-1 h-8 w-full px-2 text-xs")}
          >
            <option value="public">{t("modals.createChannel.publicLabel")}</option>
            <option value="private">{t("modals.createChannel.privateLabel")}</option>
          </select>
        </label>
      </div>
    </Modal>
  );
}

export function EditWorkspaceProfileModal({
  open,
  initialName,
  fallbackName,
  onClose,
  onSave,
  onReset,
}: {
  open: boolean;
  initialName: string;
  fallbackName: string;
  onClose: () => void;
  onSave: (displayName: string) => Promise<boolean>;
  onReset: () => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(initialName);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(initialName);
    setError(null);
  }, [open, initialName]);

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 32) {
      setError(t("contextMenus.workspaceDisplayNameInvalid"));
      return;
    }
    setSubmitting(true);
    setError(null);
    const ok = await onSave(trimmed);
    setSubmitting(false);
    if (ok) onClose();
    else setError(t("contextMenus.saveFailed"));
  };

  const reset = async () => {
    setSubmitting(true);
    setError(null);
    const ok = await onReset();
    setSubmitting(false);
    if (ok) onClose();
    else setError(t("contextMenus.saveFailed"));
  };

  return (
    <Modal
      open={open}
      title={t("contextMenus.editWorkspaceProfile")}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={() => void reset()} disabled={submitting}>
            {t("contextMenus.resetToDefault")}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button loading={submitting} onClick={() => void submit()}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-content-muted">
          {t("contextMenus.workspaceProfileHint", { name: fallbackName })}
        </p>
        <Input
          id="workspace-display-name"
          label={t("contextMenus.workspaceDisplayName")}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={error ?? undefined}
        />
      </div>
    </Modal>
  );
}
