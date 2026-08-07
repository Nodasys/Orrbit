import type { CompactProfileDTO, ProfileAvailableAction } from "@orrbit/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api.js";
import { copyToClipboard } from "../../lib/clipboard.js";
import { cn } from "../../lib/cn.js";
import { useDmStore } from "../../store/dm.js";
import { useUiStore } from "../../store/ui.js";
import { useUserProfileStore } from "../../store/userProfile.js";
import { useVoiceStore } from "../../store/voice.js";
import { Button } from "../ui/Button.js";
import { Icon } from "../ui/Icons.js";
import { profileDisplayName, profileHasMessaging } from "./profile-display.js";

function hasAction(profile: CompactProfileDTO, action: ProfileAvailableAction): boolean {
  return profile.availableActions.includes(action);
}

function ToolbarButton({
  label,
  icon,
  onClick,
  disabled,
  primary,
}: {
  label: string;
  icon: "message" | "phone" | "video";
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-colors",
        "disabled:cursor-not-allowed disabled:opacity-50",
        primary
          ? "bg-brand text-white hover:bg-brand/90"
          : "bg-bg-raised text-content hover:bg-bg-hover",
      )}
    >
      <Icon name={icon} size={15} />
      <span className="hidden min-[360px]:inline">{label}</span>
    </button>
  );
}

export function ProfilePrimaryActions({
  profile,
  compact = false,
}: {
  profile: CompactProfileDTO;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const refresh = useUserProfileStore((s) => s.refreshCompact);
  const openFull = useUserProfileStore((s) => s.openFullProfile);
  const closeProfile = useUserProfileStore((s) => s.closeProfile);
  const [busy, setBusy] = useState<"message" | "voice" | "video" | null>(null);
  const canMessage = profileHasMessaging(profile);

  const run = async (fn: () => Promise<void>) => {
    await fn();
    await refresh();
  };

  const openDm = async () => {
    closeProfile();
    await useDmStore.getState().resolveOrCreateDirect(profile.id);
  };

  const startCall = async (mode: "VOICE" | "VIDEO") => {
    setBusy(mode === "VOICE" ? "voice" : "video");
    try {
      const conversationId = await useDmStore.getState().resolveOrCreateDirect(profile.id);
      if (!conversationId) return;
      closeProfile();
      await useVoiceStore.getState().startCall(conversationId, mode, profileDisplayName(profile));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-2">
      {hasAction(profile, "EDIT_PROFILE") && (
        <Button
          variant="primary"
          size="sm"
          className="w-full justify-center"
          onClick={() => {
            closeProfile();
            useUiStore.getState().openSettings("account.profile");
          }}
        >
          {t("profile.editProfile")}
        </Button>
      )}

      {canMessage && (
        <div className="flex gap-1.5" role="group" aria-label={t("profile.actions")}>
          <ToolbarButton
            label={t("profile.sendMessage")}
            icon="message"
            primary
            disabled={busy !== null}
            onClick={() =>
              void (async () => {
                setBusy("message");
                try {
                  await openDm();
                } finally {
                  setBusy(null);
                }
              })()
            }
          />
          <ToolbarButton
            label={t("profile.voiceCall")}
            icon="phone"
            disabled={busy !== null}
            onClick={() => void startCall("VOICE")}
          />
          <ToolbarButton
            label={t("profile.videoCall")}
            icon="video"
            disabled={busy !== null}
            onClick={() => void startCall("VIDEO")}
          />
        </div>
      )}

      <div className={cn("flex flex-wrap gap-1.5", compact ? "items-center" : "")}>
        {hasAction(profile, "ADD_CONTACT") && (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 text-xs"
            onClick={() =>
              void run(async () => {
                await api.sendDmContactRequest(profile.id);
              })
            }
          >
            {t("profile.addContact")}
          </Button>
        )}
        {hasAction(profile, "ACCEPT_CONTACT") && (
          <Button
            variant="primary"
            size="sm"
            className="h-8 text-xs"
            onClick={() =>
              void run(async () => {
                const list = await api.listDmContacts();
                const incoming = list.incoming.find((c) => c.user.id === profile.id);
                if (incoming) await api.acceptDmContact(incoming.id);
              })
            }
          >
            {t("profile.acceptContact")}
          </Button>
        )}
        {hasAction(profile, "UNBLOCK") && (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 text-xs"
            onClick={() =>
              void run(async () => {
                await api.unblockDmUser(profile.id);
              })
            }
          >
            {t("profile.unblock")}
          </Button>
        )}
        {hasAction(profile, "VIEW_FULL_PROFILE") && compact && (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 text-xs"
            onClick={() => openFull(profile.id)}
          >
            {t("profile.viewFull")}
          </Button>
        )}
      </div>

      {profile.messagingUnavailableReason && !canMessage && !profile.isSelf && (
        <p className="px-0.5 text-[11px] text-content-faint">
          {t(profile.messagingUnavailableReason, {
            defaultValue: "You cannot message this user because of their privacy settings.",
          })}
        </p>
      )}
    </div>
  );
}

export function ProfileMoreMenu({ profile }: { profile: CompactProfileDTO }) {
  const { t } = useTranslation();
  const refresh = useUserProfileStore((s) => s.refreshCompact);
  const [open, setOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [nickOpen, setNickOpen] = useState(false);
  const [note, setNote] = useState("");
  const [nickname, setNickname] = useState(profile.personalNickname ?? "");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setNickname(profile.personalNickname ?? "");
  }, [profile.personalNickname]);

  const items: Array<{ id: string; label: string; onClick: () => void; danger?: boolean }> = [];

  if (hasAction(profile, "COPY_USERNAME")) {
    items.push({
      id: "copy-username",
      label: t("profile.copyUsername"),
      onClick: () => {
        void copyToClipboard(profile.username ? `@${profile.username}` : profile.displayName).then(
          (ok) => {
            if (ok) {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            }
          },
        );
      },
    });
  }
  if (hasAction(profile, "COPY_USER_ID")) {
    items.push({
      id: "copy-id",
      label: t("profile.copyUserId"),
      onClick: () => {
        void copyToClipboard(profile.id).then((ok) => {
          if (ok) {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          }
        });
      },
    });
  }
  if (hasAction(profile, "SET_NICKNAME")) {
    items.push({
      id: "nickname",
      label: t("profile.setNickname"),
      onClick: () => setNickOpen(true),
    });
  }
  if (hasAction(profile, "SET_NOTE")) {
    items.push({
      id: "note",
      label: t("profile.setNote"),
      onClick: () => {
        void api.getUserPrivateNote(profile.id).then((r) => {
          setNote(r.note ?? "");
          setNoteOpen(true);
        });
      },
    });
  }
  if (hasAction(profile, "DECLINE_CONTACT")) {
    items.push({
      id: "decline",
      label: t("profile.declineContact"),
      onClick: () =>
        void (async () => {
          const list = await api.listDmContacts();
          const incoming = list.incoming.find((c) => c.user.id === profile.id);
          if (incoming) await api.declineDmContact(incoming.id);
          await refresh();
        })(),
    });
  }
  if (hasAction(profile, "CANCEL_CONTACT")) {
    items.push({
      id: "cancel",
      label: t("profile.cancelRequest"),
      onClick: () =>
        void (async () => {
          const list = await api.listDmContacts();
          const outgoing = list.outgoing.find((c) => c.user.id === profile.id);
          if (outgoing) await api.cancelDmContact(outgoing.id);
          await refresh();
        })(),
    });
  }
  if (hasAction(profile, "REMOVE_CONTACT")) {
    items.push({
      id: "remove",
      label: t("profile.removeContact"),
      onClick: () => void api.removeDmContact(profile.id).then(() => refresh()),
    });
  }
  if (hasAction(profile, "BLOCK")) {
    items.push({
      id: "block",
      label: t("profile.block"),
      danger: true,
      onClick: () => {
        if (window.confirm(t("profile.blockConfirm"))) {
          void api.blockDmUser(profile.id).then(() => refresh());
        }
      },
    });
  }
  if (hasAction(profile, "REPORT")) {
    items.push({
      id: "report",
      label: t("profile.report"),
      danger: true,
      onClick: () => {
        void api.reportDmUser(profile.id).then(() => {
          window.alert(t("profile.reportSubmitted"));
        });
      },
    });
  }

  if (items.length === 0 && !nickOpen && !noteOpen) return null;

  return (
    <div className="relative shrink-0">
      <Button
        variant="ghost"
        size="sm"
        className="h-8 justify-start px-2 text-xs"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        {t("profile.more")}
        {copied && <span className="ml-2 text-[10px] text-success">{t("common.copied")}</span>}
      </Button>
      {open && items.length > 0 && (
        <div
          className="absolute right-0 top-full z-50 mt-1 w-max min-w-[14rem] rounded-md border border-border bg-bg-panel py-1 shadow-lg"
          role="menu"
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className={cn(
                "block w-full whitespace-nowrap px-3 py-1.5 text-left text-xs hover:bg-bg-hover",
                item.danger ? "text-danger" : "text-content",
              )}
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {nickOpen && (
        <div className="mt-2 rounded-md border border-border bg-bg-raised p-2">
          <label className="text-[10px] uppercase text-content-faint">
            {t("profile.personalNickname")}
          </label>
          <input
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            className="mt-1 w-full rounded border border-border bg-bg px-2 py-1 text-xs text-content"
            maxLength={64}
          />
          <div className="mt-2 flex gap-1">
            <Button
              size="sm"
              onClick={() =>
                void (async () => {
                  if (nickname.trim()) await api.setUserNickname(profile.id, nickname.trim());
                  else await api.clearUserNickname(profile.id);
                  setNickOpen(false);
                  await refresh();
                })()
              }
            >
              {t("common.save")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setNickOpen(false)}>
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      )}

      {noteOpen && (
        <div className="mt-2 rounded-md border border-border bg-bg-raised p-2">
          <label className="text-[10px] uppercase text-content-faint">
            {t("profile.privateNote")}
          </label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="mt-1 w-full rounded border border-border bg-bg px-2 py-1 text-xs text-content"
            rows={3}
            maxLength={1000}
          />
          <div className="mt-2 flex gap-1">
            <Button
              size="sm"
              onClick={() =>
                void (async () => {
                  if (note.trim()) await api.setUserPrivateNote(profile.id, note.trim());
                  setNoteOpen(false);
                  await refresh();
                })()
              }
            >
              {t("common.save")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setNoteOpen(false)}>
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
