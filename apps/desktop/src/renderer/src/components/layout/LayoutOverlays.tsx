import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { resolveWorkspaceMemberName } from "@orrbit/shared";
import { useChatStore } from "../../store/chat.js";
import { useAuthStore } from "../../store/auth.js";
import { registerModalRequestHandler, type ModalRequest } from "../../lib/contextMenus.js";
import {
  ChannelSettingsModal,
  ConfirmDialog,
  EditWorkspaceProfileModal,
  WorkspaceSettingsModal,
} from "../modals/ContextModals.js";

export function LayoutOverlays() {
  const { t } = useTranslation();
  const workspaces = useChatStore((state) => state.workspaces);
  const activeWorkspaceId = useChatStore((state) => state.activeWorkspaceId);
  const channels = useChatStore((state) => state.channels);
  const myWorkspaceMember = useChatStore((state) => state.myWorkspaceMember);
  const user = useAuthStore((state) => state.user);
  const updateWorkspaceDetails = useChatStore((state) => state.updateWorkspaceDetails);
  const deleteWorkspaceById = useChatStore((state) => state.deleteWorkspaceById);
  const updateChannelDetails = useChatStore((state) => state.updateChannelDetails);
  const deleteChannelById = useChatStore((state) => state.deleteChannelById);
  const updateMyWorkspaceProfile = useChatStore((state) => state.updateMyWorkspaceProfile);
  const removeWorkspaceMember = useChatStore((state) => state.removeWorkspaceMember);

  const workspace = workspaces.find((item) => item.id === activeWorkspaceId) ?? null;
  const [modal, setModal] = useState<ModalRequest | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  useEffect(() => {
    registerModalRequestHandler((request) => setModal(request));
  }, []);

  const closeModal = () => setModal(null);
  const channel =
    modal?.type === "channel-settings" || modal?.type === "confirm-delete-channel"
      ? channels.find((item) => item.id === modal.channelId) ?? null
      : null;

  const fallbackProfileName = user?.displayName || user?.username || user?.email || "";

  return (
    <>
      <WorkspaceSettingsModal
        open={modal?.type === "workspace-settings"}
        initialName={workspace?.name ?? ""}
        initialDescription={workspace?.description ?? ""}
        onClose={closeModal}
        onSave={async (input) => {
          if (!workspace) return false;
          return updateWorkspaceDetails(workspace.id, input);
        }}
      />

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
          setConfirmLoading(true);
          const ok = await deleteWorkspaceById(workspace.id);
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
    </>
  );
}

export function useWorkspaceProfileName(): string {
  const user = useAuthStore((state) => state.user);
  const myWorkspaceMember = useChatStore((state) => state.myWorkspaceMember);
  if (myWorkspaceMember) return resolveWorkspaceMemberName(myWorkspaceMember);
  return user?.displayName || user?.username || user?.email || "";
}
