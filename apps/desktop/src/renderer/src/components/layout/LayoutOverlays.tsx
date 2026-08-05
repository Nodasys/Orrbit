import { resolveWorkspaceMemberName } from "@orrbit/shared";
import { lazy, Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { type ModalRequest, registerModalRequestHandler } from "../../lib/contextMenus.js";
import { useAuthStore } from "../../store/auth.js";
import { useChatStore } from "../../store/chat.js";
import { useDmStore } from "../../store/dm.js";
import { useWorkspaceSettingsStore } from "../../store/workspaceSettings.js";
import { ReactionPickerHost } from "../messages/ReactionPickerHost.js";
import {
  ChannelSettingsModal,
  ConfirmDialog,
  EditWorkspaceProfileModal,
} from "../modals/ContextModals.js";
import { UserProfilePopover } from "../profile/UserProfilePopover.js";

const WorkspaceSettingsPanel = lazy(() =>
  import("../workspace-settings/WorkspaceSettingsPanel.js").then((m) => ({
    default: m.WorkspaceSettingsPanel,
  })),
);

export function LayoutOverlays() {
  const { t } = useTranslation();
  const workspaces = useChatStore((state) => state.workspaces);
  const activeWorkspaceId = useChatStore((state) => state.activeWorkspaceId);
  const channels = useChatStore((state) => state.channels);
  const myWorkspaceMember = useChatStore((state) => state.myWorkspaceMember);
  const user = useAuthStore((state) => state.user);
  const updateChannelDetails = useChatStore((state) => state.updateChannelDetails);
  const deleteWorkspaceById = useChatStore((state) => state.deleteWorkspaceById);
  const deleteChannelById = useChatStore((state) => state.deleteChannelById);
  const deleteChannelMessage = useChatStore((state) => state.deleteMessage);
  const updateMyWorkspaceProfile = useChatStore((state) => state.updateMyWorkspaceProfile);
  const removeWorkspaceMember = useChatStore((state) => state.removeWorkspaceMember);
  const deleteDmMessage = useDmStore((state) => state.deleteMessage);

  const workspace = workspaces.find((item) => item.id === activeWorkspaceId) ?? null;
  const workspaceSettingsOpen = useWorkspaceSettingsStore((s) => s.open);
  const [modal, setModal] = useState<ModalRequest | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  useEffect(() => {
    registerModalRequestHandler((request) => setModal(request));
  }, []);

  const closeModal = () => setModal(null);
  const channel =
    modal?.type === "channel-settings" || modal?.type === "confirm-delete-channel"
      ? (channels.find((item) => item.id === modal.channelId) ?? null)
      : null;

  const fallbackProfileName = user?.displayName || user?.username || user?.email || "";

  return (
    <>
      {workspaceSettingsOpen ? (
        <Suspense fallback={null}>
          <WorkspaceSettingsPanel />
        </Suspense>
      ) : null}
      <UserProfilePopover />
      <ReactionPickerHost />

      <ChannelSettingsModal
        open={modal?.type === "channel-settings"}
        initialName={channel?.name ?? ""}
        initialTopic={channel?.topic ?? ""}
        initialType={channel?.type ?? "public"}
        onClose={closeModal}
        onSave={async (input) => {
          if (!channel) return false;
          return updateChannelDetails(channel.id, input);
        }}
      />

      <EditWorkspaceProfileModal
        open={modal?.type === "workspace-profile"}
        initialName={myWorkspaceMember?.workspaceDisplayName ?? fallbackProfileName}
        fallbackName={fallbackProfileName}
        onClose={closeModal}
        onSave={async (displayName) => updateMyWorkspaceProfile(displayName)}
        onReset={async () => updateMyWorkspaceProfile(null)}
      />

      <ConfirmDialog
        open={modal?.type === "confirm-delete-workspace"}
        title={t("contextMenus.deleteWorkspace")}
        description={t("contextMenus.cannotBeUndone")}
        confirmLabel={t("contextMenus.deleteWorkspace")}
        destructive
        loading={confirmLoading}
        onClose={closeModal}
        onConfirm={async () => {
          if (!workspace) return;
          const password = window.prompt("Enter your account password");
          if (!password) return;
          const confirmation = window.prompt(`Type DELETE ${workspace.name}`);
          if (!confirmation) return;
          setConfirmLoading(true);
          const ok = await deleteWorkspaceById(workspace.id, {
            password,
            confirmation,
          });
          setConfirmLoading(false);
          if (ok) closeModal();
        }}
      />

      <ConfirmDialog
        open={modal?.type === "confirm-delete-channel"}
        title={t("contextMenus.deleteChannel")}
        description={t("contextMenus.cannotBeUndone")}
        confirmLabel={t("contextMenus.deleteChannel")}
        destructive
        loading={confirmLoading}
        onClose={closeModal}
        onConfirm={async () => {
          if (modal?.type !== "confirm-delete-channel") return;
          setConfirmLoading(true);
          const ok = await deleteChannelById(modal.channelId);
          setConfirmLoading(false);
          if (ok) closeModal();
        }}
      />

      <ConfirmDialog
        open={modal?.type === "confirm-remove-member"}
        title={t("contextMenus.removeFromWorkspace")}
        description={t("contextMenus.areYouSure")}
        confirmLabel={t("contextMenus.removeFromWorkspace")}
        destructive
        loading={confirmLoading}
        onClose={closeModal}
        onConfirm={async () => {
          if (modal?.type !== "confirm-remove-member") return;
          setConfirmLoading(true);
          const ok = await removeWorkspaceMember(modal.memberId);
          setConfirmLoading(false);
          if (ok) closeModal();
        }}
      />

      <ConfirmDialog
        open={modal?.type === "confirm-delete-channel-message"}
        title={t("message.delete")}
        description={t("message.deleteConfirm")}
        confirmLabel={t("message.delete")}
        destructive
        loading={confirmLoading}
        onClose={closeModal}
        onConfirm={async () => {
          if (modal?.type !== "confirm-delete-channel-message") return;
          setConfirmLoading(true);
          await deleteChannelMessage(modal.messageId);
          setConfirmLoading(false);
          closeModal();
        }}
      />

      <ConfirmDialog
        open={modal?.type === "confirm-delete-dm-message"}
        title={
          modal?.type === "confirm-delete-dm-message" && modal.forEveryone
            ? t("dm.deleteForEveryone")
            : t("dm.deleteForMe")
        }
        description={
          modal?.type === "confirm-delete-dm-message" && modal.forEveryone
            ? t("dm.deleteForEveryoneConfirm")
            : t("dm.deleteForMeConfirm")
        }
        confirmLabel={
          modal?.type === "confirm-delete-dm-message" && modal.forEveryone
            ? t("dm.deleteForEveryone")
            : t("dm.deleteForMe")
        }
        destructive
        loading={confirmLoading}
        onClose={closeModal}
        onConfirm={async () => {
          if (modal?.type !== "confirm-delete-dm-message") return;
          setConfirmLoading(true);
          await deleteDmMessage(modal.messageId, modal.forEveryone);
          setConfirmLoading(false);
          closeModal();
        }}
      />
    </>
  );
}

export function useWorkspaceProfileName(): string {
  const user = useAuthStore((state) => state.user);
  const myWorkspaceMember = useChatStore((state) => state.myWorkspaceMember);
  if (myWorkspaceMember) return resolveWorkspaceMemberName(myWorkspaceMember);
  return user?.displayName || user?.username || user?.email || "";
}
