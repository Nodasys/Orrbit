import {
  DM_LIMITS,
  type DmUserSummaryDTO,
  type GlobalUserSearchResultDTO,
  GROUP_ICON_IMAGE_PRESET,
  IMAGE_SOURCE_MAX_BYTES,
} from "@orrbit/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError, api } from "../../lib/api.js";
import {
  groupInviteBlockedReason,
  searchUserToSummary,
  userDisplayName,
} from "../../lib/dm-group-helpers.js";
import { getUserFacingErrorMessage } from "../../lib/user-facing-error.js";
import { useAuthStore } from "../../store/auth.js";
import { useDmStore } from "../../store/dm.js";
import { ImageUploadField } from "../image-editor/ImageUploadField.js";
import { Avatar } from "../ui/Avatar.js";
import { Button } from "../ui/Button.js";
import { Icon } from "../ui/Icons.js";
import { Input } from "../ui/Input.js";
import { Spinner } from "../ui/Spinner.js";

type SearchState = "idle" | "typing" | "loading" | "results" | "empty" | "error";

const MAX_SELECT = DM_LIMITS.GROUP_MAX_MEMBERS - 1;

export function CreateGroupModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const currentUserId = useAuthStore((s) => s.user?.id);
  const createGroup = useDmStore((s) => s.createGroup);
  const uploadGroupIcon = useDmStore((s) => s.uploadGroupIcon);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<DmUserSummaryDTO[]>([]);
  const [groupName, setGroupName] = useState("");
  const [iconFile, setIconFile] = useState<File | null>(null);
  const [iconPreviewUrl, setIconPreviewUrl] = useState<string | null>(null);
  const [users, setUsers] = useState<GlobalUserSearchResultDTO[]>([]);
  const [state, setState] = useState<SearchState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const requestId = useRef(0);
  const abort = useRef<AbortController | null>(null);

  const selectedIds = new Set(selected.map((user) => user.id));

  useEffect(() => {
    return () => {
      if (iconPreviewUrl) URL.revokeObjectURL(iconPreviewUrl);
    };
  }, [iconPreviewUrl]);

  const search = useCallback(async () => {
    const q = query.trim();
    if (q.length < DM_LIMITS.USER_SEARCH_MIN_LENGTH) {
      setUsers([]);
      setState("idle");
      return;
    }
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const currentRequest = ++requestId.current;
    setState("loading");
    setError(null);
    try {
      const page = await api.searchOrrbitUsers({ q, limit: 20 }, controller.signal);
      if (currentRequest !== requestId.current) return;
      setUsers(page.users.filter((user) => user.id !== currentUserId));
      setState(page.users.length === 0 ? "empty" : "results");
    } catch (cause) {
      if (controller.signal.aborted || currentRequest !== requestId.current) return;
      const code = cause instanceof ApiError ? cause.code : "SEARCH_UNAVAILABLE";
      setError(
        t(`dm.userSearch.errors.${code}`, {
          defaultValue: getUserFacingErrorMessage(cause, "generic"),
        }),
      );
      setState("error");
    }
  }, [query, t, currentUserId]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < DM_LIMITS.USER_SEARCH_MIN_LENGTH) {
      abort.current?.abort();
      setUsers([]);
      setState(q.length === 0 ? "idle" : "typing");
      return;
    }
    setState("typing");
    const timer = window.setTimeout(() => void search(), 300);
    return () => window.clearTimeout(timer);
  }, [query, search]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const toggleUser = (user: GlobalUserSearchResultDTO) => {
    setError(null);
    if (selectedIds.has(user.id)) {
      setSelected((current) => current.filter((entry) => entry.id !== user.id));
      return;
    }
    const blocked = groupInviteBlockedReason(user, t);
    if (blocked) {
      setError(blocked);
      return;
    }
    if (selected.length >= MAX_SELECT) {
      setError(t("dm.group.create.memberLimit", { max: DM_LIMITS.GROUP_MAX_MEMBERS }));
      return;
    }
    setSelected((current) => [...current, searchUserToSummary(user)]);
  };

  const removeSelected = (userId: string) => {
    setSelected((current) => current.filter((entry) => entry.id !== userId));
  };

  const onPickIcon = async (file: File) => {
    if (iconPreviewUrl) URL.revokeObjectURL(iconPreviewUrl);
    setIconFile(file);
    setIconPreviewUrl(URL.createObjectURL(file));
    return true;
  };

  const onClearIcon = async () => {
    if (iconPreviewUrl) URL.revokeObjectURL(iconPreviewUrl);
    setIconFile(null);
    setIconPreviewUrl(null);
    return true;
  };

  const submit = async () => {
    if (selected.length === 0) {
      setError(t("dm.group.create.noMembers"));
      return;
    }
    setCreating(true);
    setError(null);
    const id = await createGroup({
      memberIds: selected.map((user) => user.id),
      name: groupName.trim() || undefined,
    });
    if (!id) {
      setCreating(false);
      setError(useDmStore.getState().error ?? t("dm.group.create.failed"));
      return;
    }
    if (iconFile) {
      const ok = await uploadGroupIcon(id, iconFile);
      if (!ok) {
        setCreating(false);
        setError(useDmStore.getState().error ?? t("dm.group.details.iconFailed"));
        onClose();
        return;
      }
    }
    setCreating(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center bg-overlay/60 p-3 pt-[8vh] backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-group-title"
        className="flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-border bg-bg-panel shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <h2 id="create-group-title" className="text-sm font-semibold text-content">
              {t("dm.group.create.title")}
            </h2>
            <p className="text-xs text-content-faint">{t("dm.group.create.description")}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
            {t("common.close")}
          </Button>
        </header>

        <div className="space-y-3 border-b border-border px-4 py-3">
          <ImageUploadField
            preset={GROUP_ICON_IMAGE_PRESET}
            previewLabel={groupName.trim() || t("dm.group.create.title")}
            currentImageUrl={iconPreviewUrl}
            uploading={false}
            onUpload={onPickIcon}
            onRemove={iconPreviewUrl ? onClearIcon : undefined}
            changeLabel={t("dm.group.details.changeIcon")}
            removeLabel={t("dm.group.details.removeIcon")}
            hint={t("imageEditor.workspaceIconHint", {
              maxMb: Math.round(IMAGE_SOURCE_MAX_BYTES / (1024 * 1024)),
            })}
          />
          <Input
            id="group-name"
            label={t("dm.group.create.nameLabel")}
            placeholder={t("dm.group.create.namePlaceholder")}
            value={groupName}
            onChange={(event) => setGroupName(event.target.value)}
            maxLength={100}
          />
          {selected.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {selected.map((user) => (
                <span
                  key={user.id}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-bg px-2 py-1 text-[11px] text-content"
                >
                  {userDisplayName(user)}
                  <button
                    type="button"
                    className="text-content-faint hover:text-content"
                    aria-label={t("dm.group.create.removeMember", { name: userDisplayName(user) })}
                    onClick={() => removeSelected(user.id)}
                  >
                    <Icon name="close" size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <p className="text-[11px] text-content-faint">
            {t("dm.group.create.memberCount", {
              count: selected.length + 1,
              max: DM_LIMITS.GROUP_MAX_MEMBERS,
            })}
          </p>
        </div>

        <div className="px-4 py-3">
          <Input
            id="group-member-search"
            label={t("dm.group.create.searchLabel")}
            placeholder={t("dm.userSearch.placeholder")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            autoFocus
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {state === "loading" && (
            <div className="flex justify-center py-8">
              <Spinner />
            </div>
          )}
          {state === "idle" && (
            <p className="px-2 py-6 text-center text-xs text-content-faint">
              {t("dm.group.create.searchIdle")}
            </p>
          )}
          {state === "typing" && (
            <p className="px-2 py-6 text-center text-xs text-content-faint">
              {t("dm.userSearch.idle")}
            </p>
          )}
          {state === "empty" && (
            <p className="px-2 py-6 text-center text-xs text-content-faint">
              {t("dm.userSearch.noResults")}
            </p>
          )}
          {state === "results" && (
            <ul className="space-y-1">
              {users.map((user) => {
                const picked = selectedIds.has(user.id);
                const blocked = groupInviteBlockedReason(user, t);
                const disabled = Boolean(blocked) && !picked;
                return (
                  <li key={user.id}>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleUser(user)}
                      aria-disabled={disabled}
                      title={blocked ?? undefined}
                      className={`flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left ${
                        disabled ? "cursor-not-allowed opacity-55" : "hover:bg-bg-hover"
                      }`}
                    >
                      <Avatar
                        name={userDisplayName(searchUserToSummary(user))}
                        avatarUrl={user.avatarUrl}
                        size={32}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-content">
                          {userDisplayName(searchUserToSummary(user))}
                        </p>
                        <p className="truncate text-[10px] text-content-faint">
                          {blocked
                            ? blocked
                            : `@${user.username} · ${t(`dm.userSearch.relationship.${user.relationship}`)}`}
                        </p>
                      </div>
                      {picked && (
                        <span className="shrink-0 text-xs font-bold text-brand" aria-hidden>
                          ✓
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-border px-4 py-3">
          <p className="text-xs text-danger" role="alert">
            {error}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button
              size="sm"
              loading={creating}
              disabled={selected.length === 0}
              onClick={() => void submit()}
            >
              {t("dm.group.create.submit")}
            </Button>
          </div>
        </footer>
      </section>
    </div>
  );
}
