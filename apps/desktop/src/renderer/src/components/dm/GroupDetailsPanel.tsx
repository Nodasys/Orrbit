import {
  DM_LIMITS,
  type GlobalUserSearchResultDTO,
  GROUP_ICON_IMAGE_PRESET,
  IMAGE_SOURCE_MAX_BYTES,
} from "@orrbit/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api.js";
import {
  dmConversationTitle,
  groupInviteBlockedReason,
  searchUserToSummary,
  userDisplayName,
} from "../../lib/dm-group-helpers.js";
import { useAuthStore } from "../../store/auth.js";
import { useDmStore } from "../../store/dm.js";
import { usePanelWidth } from "../../store/panelWidths.js";
import { ImageUploadField } from "../image-editor/ImageUploadField.js";
import { PanelResizeHandle } from "../layout/PanelResizeHandle.js";
import { ProfileTrigger } from "../profile/ProfileTrigger.js";
import { Avatar } from "../ui/Avatar.js";
import { Button } from "../ui/Button.js";
import { Icon } from "../ui/Icons.js";
import { Input } from "../ui/Input.js";
import { Spinner } from "../ui/Spinner.js";
import { GroupCompositeAvatar } from "./GroupCompositeAvatar.js";

export function GroupDetailsPanel() {
  const { t } = useTranslation();
  const currentUserId = useAuthStore((s) => s.user?.id);
  const sideWidth = usePanelWidth("dmSide");
  const activeDetail = useDmStore((s) => s.activeDetail);
  const setGroupDetailsOpen = useDmStore((s) => s.setGroupDetailsOpen);
  const updateGroup = useDmStore((s) => s.updateGroup);
  const addGroupMember = useDmStore((s) => s.addGroupMember);
  const removeGroupMember = useDmStore((s) => s.removeGroupMember);
  const leaveGroup = useDmStore((s) => s.leaveGroup);
  const transferOwnership = useDmStore((s) => s.transferOwnership);
  const uploadGroupIcon = useDmStore((s) => s.uploadGroupIcon);
  const removeGroupIcon = useDmStore((s) => s.removeGroupIcon);

  const [nameDraft, setNameDraft] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [iconError, setIconError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [addingMember, setAddingMember] = useState(false);
  const [addQuery, setAddQuery] = useState("");
  const [addResults, setAddResults] = useState<GlobalUserSearchResultDTO[]>([]);
  const [addLoading, setAddLoading] = useState(false);
  const [actingOn, setActingOn] = useState<string | null>(null);
  const [transferTarget, setTransferTarget] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const conversationId = activeDetail?.id;
  const isGroup = activeDetail?.type === "GROUP";
  const isOwner = isGroup && activeDetail.ownerId === currentUserId;
  const title = dmConversationTitle(activeDetail);

  // Reset local editor state when the open group changes (or its name updates remotely).
  useEffect(() => {
    if (!conversationId) return;
    setNameDraft(activeDetail?.name ?? "");
    setAddingMember(false);
    setAddQuery("");
    setAddResults([]);
    setTransferTarget(null);
    setActionError(null);
  }, [conversationId, activeDetail?.name]);

  const searchMembers = useCallback(async () => {
    const q = addQuery.trim();
    if (q.length < DM_LIMITS.USER_SEARCH_MIN_LENGTH) {
      setAddResults([]);
      return;
    }
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setAddLoading(true);
    try {
      const page = await api.searchOrrbitUsers({ q, limit: 10 }, controller.signal);
      const existing = new Set(activeDetail?.members.map((member) => member.userId) ?? []);
      setAddResults(
        page.users.filter((user) => user.id !== currentUserId && !existing.has(user.id)),
      );
    } catch {
      setAddResults([]);
    } finally {
      setAddLoading(false);
    }
  }, [addQuery, currentUserId, activeDetail?.members]);

  useEffect(() => {
    if (!addingMember) return;
    const timer = window.setTimeout(() => void searchMembers(), 300);
    return () => window.clearTimeout(timer);
  }, [addingMember, searchMembers]);

  if (!isGroup || !activeDetail || !conversationId) return null;

  const saveName = async () => {
    setSavingName(true);
    setActionError(null);
    const ok = await updateGroup(conversationId, {
      name: nameDraft.trim() ? nameDraft.trim() : null,
    });
    setSavingName(false);
    if (!ok) setActionError(t("dm.group.details.saveFailed"));
  };

  const onUploadIcon = async (file: File) => {
    setUploadingIcon(true);
    setIconError(null);
    const ok = await uploadGroupIcon(conversationId, file);
    setUploadingIcon(false);
    if (!ok) setIconError(t("dm.group.details.iconFailed"));
    return ok;
  };

  const onRemoveIcon = async () => {
    setUploadingIcon(true);
    setIconError(null);
    const ok = await removeGroupIcon(conversationId);
    setUploadingIcon(false);
    if (!ok) setIconError(t("dm.group.details.iconFailed"));
    return ok;
  };

  const act = async (userId: string, action: () => Promise<boolean>) => {
    setActingOn(userId);
    setActionError(null);
    const ok = await action();
    setActingOn(null);
    if (!ok) {
      setActionError(t("dm.group.details.actionFailed"));
    }
  };

  const confirmTransfer = async () => {
    if (!transferTarget) return;
    const ok = await transferOwnership(conversationId, transferTarget);
    if (ok) setTransferTarget(null);
    else setActionError(t("dm.group.details.transferFailed"));
  };

  const atMemberLimit = activeDetail.memberCount >= DM_LIMITS.GROUP_MAX_MEMBERS;

  return (
    <aside
      style={{ width: sideWidth }}
      className="relative flex h-full min-h-0 shrink-0 flex-col border-l border-border-subtle bg-bg-raised"
    >
      <PanelResizeHandle panel="dmSide" edge="left" />
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-border-subtle px-3">
        <p className="truncate text-xs font-semibold text-content">{t("dm.group.details.title")}</p>
        <button
          type="button"
          onClick={() => setGroupDetailsOpen(false)}
          className="rounded-md p-1 text-content-faint hover:bg-bg-hover hover:text-content"
          title={t("common.close")}
        >
          <Icon name="close" size={14} />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {isOwner && (
          <ImageUploadField
            preset={GROUP_ICON_IMAGE_PRESET}
            previewLabel={title}
            currentImageUrl={activeDetail.iconUrl}
            uploading={uploadingIcon}
            error={iconError}
            onUpload={onUploadIcon}
            onRemove={activeDetail.iconUrl ? onRemoveIcon : undefined}
            changeLabel={t("dm.group.details.changeIcon")}
            removeLabel={t("dm.group.details.removeIcon")}
            hint={t("imageEditor.workspaceIconHint", {
              maxMb: Math.round(IMAGE_SOURCE_MAX_BYTES / (1024 * 1024)),
            })}
            preview={
              <GroupCompositeAvatar
                name={title}
                iconUrl={activeDetail.iconUrl}
                memberPreviews={activeDetail.memberPreviews}
                size={56}
              />
            }
          />
        )}

        {!isOwner && (
          <div className="flex justify-center">
            <GroupCompositeAvatar
              name={title}
              iconUrl={activeDetail.iconUrl}
              memberPreviews={activeDetail.memberPreviews}
              size={56}
            />
          </div>
        )}

        {isOwner ? (
          <div className="space-y-2">
            <Input
              id="group-details-name"
              label={t("dm.group.details.nameLabel")}
              value={nameDraft}
              onChange={(event) => setNameDraft(event.target.value)}
              maxLength={100}
            />
            <Button size="sm" loading={savingName} onClick={() => void saveName()}>
              {t("dm.group.details.saveName")}
            </Button>
          </div>
        ) : (
          <div>
            <p className="text-[11px] font-medium text-content-muted">
              {t("dm.group.details.nameLabel")}
            </p>
            <p className="text-sm text-content">{title}</p>
          </div>
        )}

        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-content">
              {t("dm.group.details.membersTitle", { count: activeDetail.memberCount })}
            </p>
            {isOwner && !atMemberLimit && (
              <Button size="sm" variant="ghost" onClick={() => setAddingMember((open) => !open)}>
                {addingMember ? t("common.cancel") : t("dm.group.details.addMembers")}
              </Button>
            )}
            {isOwner && atMemberLimit && (
              <p className="text-[11px] text-content-faint">{t("dm.group.details.memberLimit")}</p>
            )}
          </div>

          {addingMember && isOwner && (
            <div className="mb-3 space-y-2 rounded-md border border-border bg-bg-panel p-2">
              <Input
                id="add-member-search"
                label={t("dm.group.create.searchLabel")}
                placeholder={t("dm.userSearch.placeholder")}
                value={addQuery}
                onChange={(event) => setAddQuery(event.target.value)}
              />
              {addLoading && (
                <div className="flex justify-center py-2">
                  <Spinner className="h-4 w-4" />
                </div>
              )}
              <ul className="max-h-40 space-y-1 overflow-y-auto">
                {addResults.map((user) => {
                  const blocked = groupInviteBlockedReason(user, t);
                  return (
                    <li key={user.id}>
                      <button
                        type="button"
                        disabled={Boolean(blocked) || actingOn === user.id}
                        title={blocked ?? undefined}
                        onClick={() => {
                          if (blocked) {
                            setActionError(blocked);
                            return;
                          }
                          void act(user.id, async () => {
                            const ok = await addGroupMember(conversationId, user.id);
                            if (ok) {
                              setAddResults((current) =>
                                current.filter((entry) => entry.id !== user.id),
                              );
                            }
                            return ok;
                          });
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-bg-hover disabled:cursor-not-allowed disabled:opacity-55"
                      >
                        <Avatar
                          name={userDisplayName(searchUserToSummary(user))}
                          avatarUrl={user.avatarUrl}
                          size={28}
                        />
                        <span className="min-w-0 flex-1 truncate text-xs text-content">
                          {userDisplayName(searchUserToSummary(user))}
                          {blocked ? (
                            <span className="mt-0.5 block text-[10px] text-content-faint">
                              {blocked}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <ul className="space-y-1">
            {activeDetail.members.map((member) => {
              const label = userDisplayName(member.user);
              const owner = member.role === "OWNER" || member.userId === activeDetail.ownerId;
              const isSelf = member.userId === currentUserId;
              return (
                <li
                  key={member.userId}
                  className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-bg-hover/60"
                >
                  <ProfileTrigger userId={member.userId} className="shrink-0 rounded-full">
                    <Avatar name={label} avatarUrl={member.user.avatarUrl} size={30} />
                  </ProfileTrigger>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-content">
                      {label}
                      {isSelf && (
                        <span className="ml-1 text-content-faint">
                          ({t("dm.userSearch.relationship.self")})
                        </span>
                      )}
                    </p>
                    {owner && (
                      <p className="text-[10px] text-brand">{t("dm.group.details.ownerBadge")}</p>
                    )}
                  </div>
                  {isOwner && !owner && (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={actingOn === member.userId}
                        onClick={() =>
                          void act(member.userId, () =>
                            removeGroupMember(conversationId, member.userId),
                          )
                        }
                      >
                        {t("dm.group.details.removeMember")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setTransferTarget(member.userId)}
                      >
                        {t("dm.group.details.transfer")}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        {transferTarget && isOwner && (
          <div className="rounded-md border border-border bg-bg-panel p-3">
            <p className="text-xs text-content">{t("dm.group.details.transferConfirm")}</p>
            <div className="mt-2 flex gap-2">
              <Button size="sm" onClick={() => void confirmTransfer()}>
                {t("dm.group.details.transferConfirmAction")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setTransferTarget(null)}>
                {t("common.cancel")}
              </Button>
            </div>
          </div>
        )}

        {actionError && (
          <p className="text-xs text-danger" role="alert">
            {actionError}
          </p>
        )}
      </div>

      <footer className="shrink-0 border-t border-border px-4 py-3">
        {!isOwner ? (
          <Button
            variant="danger"
            size="sm"
            className="w-full"
            loading={actingOn === "leave"}
            onClick={() =>
              void (async () => {
                setActingOn("leave");
                setActionError(null);
                const ok = await leaveGroup(conversationId);
                setActingOn(null);
                if (!ok) setActionError(t("dm.group.details.actionFailed"));
              })()
            }
          >
            {t("dm.group.details.leave")}
          </Button>
        ) : (
          <p className="text-[11px] text-content-faint">{t("dm.group.details.ownerLeaveHint")}</p>
        )}
      </footer>
    </aside>
  );
}
