import type { CompactProfileDTO, ProfileAvailableAction } from "@orrbit/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api.js";
import { copyToClipboard } from "../../lib/clipboard.js";
import { cn } from "../../lib/cn.js";
import { useDmStore } from "../../store/dm.js";
import { useUiStore } from "../../store/ui.js";
import { useUserProfileStore } from "../../store/userProfile.js";
import { Button } from "../ui/Button.js";

function hasAction(profile: CompactProfileDTO, action: ProfileAvailableAction): boolean {
  return profile.availableActions.includes(action);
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
  const btn = cn("justify-start", compact ? "h-8 text-xs" : "");

  const run = async (fn: () => Promise<void>) => {
    await fn();
    await refresh();
  };

  return (
    <div className="flex flex-col gap-1">
      {hasAction(profile, "EDIT_PROFILE") && (
        <Button
          variant="primary"
          size="sm"
          className={btn}
          onClick={() => {
            closeProfile();
            useUiStore.getState().openSettings("account.profile");
          }}
        >
          {t("profile.editProfile", { defaultValue: "Edit profile" })}
        </Button>
      )}
      {(hasAction(profile, "SEND_MESSAGE") || hasAction(profile, "OPEN_CONVERSATION")) && (
        <Button
          variant="primary"
          size="sm"
          className={btn}
          onClick={() =>
            void run(async () => {
              closeProfile();
              await useDmStore.getState().resolveOrCreateDirect(profile.id);
            })
          }
        >
          {t("profile.sendMessage")}
        </Button>
      )}
      {hasAction(profile, "ADD_CONTACT") && (
        <Button
          variant="ghost"
          size="sm"
          className={btn}
          onClick={() =>
            void run(async () => {
              await api.sendDmContactRequest(profile.id);
            })
          }
        >
          {t("profile.addContact", { defaultValue: "Add contact" })}
        </Button>
      )}
      {hasAction(profile, "ACCEPT_CONTACT") && (
        <Button
          variant="primary"
          size="sm"
          className={btn}
          onClick={() =>
            void run(async () => {
              const list = await api.listDmContacts();
              const incoming = list.incoming.find((c) => c.user.id === profile.id);
              if (incoming) await api.acceptDmContact(incoming.id);
            })
          }
        >
          {t("profile.acceptContact", { defaultValue: "Accept contact" })}
        </Button>
      )}
      {hasAction(profile, "UNBLOCK") && (
        <Button
          variant="ghost"
          size="sm"
          className={btn}
          onClick={() =>
            void run(async () => {
              await api.unblockDmUser(profile.id);
            })
          }
        >
          {t("profile.unblock", { defaultValue: "Unblock" })}
        </Button>
      )}
      {profile.messagingUnavailableReason &&
        !hasAction(profile, "SEND_MESSAGE") &&
        !profile.isSelf && (
          <p className="px-1 text-[11px] text-content-faint">
            {t(profile.messagingUnavailableReason, {
              defaultValue: "You cannot message this user because of their privacy settings.",
            })}
          </p>
        )}
      {hasAction(profile, "VIEW_FULL_PROFILE") && compact && (
        <Button variant="ghost" size="sm" className={btn} onClick={() => openFull(profile.id)}>
          {t("profile.viewFull", { defaultValue: "View full profile" })}
        </Button>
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
        void copyToClipboard(
          profile.username ? `@${profile.username}` : profile.displayName,
        ).then((ok) => {
          if (ok) {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          }
        });
      },
    });
  }
  if (hasAction(profile, "COPY_USER_ID")) {
    items.push({
      id: "copy-id",
      label: t("profile.copyUserId", { defaultValue: "Copy user ID" }),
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
      label: t("profile.setNickname", { defaultValue: "Set personal nickname" }),
      onClick: () => setNickOpen(true),
    });
  }
  if (hasAction(profile, "SET_NOTE")) {
    items.push({
      id: "note",
      label: t("profile.setNote", { defaultValue: "Personal note" }),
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
      label: t("profile.declineContact", { defaultValue: "Decline request" }),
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
      label: t("profile.cancelRequest", { defaultValue: "Cancel request" }),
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
      label: t("profile.removeContact", { defaultValue: "Remove contact" }),
      onClick: () => void api.removeDmContact(profile.id).then(() => refresh()),
    });
  }
  if (hasAction(profile, "BLOCK")) {
    items.push({
      id: "block",
      label: t("profile.block", { defaultValue: "Block" }),
      danger: true,
      onClick: () => {
        if (window.confirm(t("profile.blockConfirm", { defaultValue: "Block this user?" }))) {
          void api.blockDmUser(profile.id).then(() => refresh());
        }
      },
    });
  }
  if (hasAction(profile, "REPORT")) {
    items.push({
      id: "report",
      label: t("profile.report", { defaultValue: "Report" }),
      danger: true,
      onClick: () => {
        void api.reportDmUser(profile.id).then(() => {
          window.alert(
            t("profile.reportSubmitted", { defaultValue: "Report submitted to this instance." }),
          );
        });
      },
    });
  }

  return (
    <div className="relative">
      <Button
        variant="ghost"
        size="sm"
        className="justify-start"
        onClick={() => setOpen((v) => !v)}
      >
        {t("profile.more", { defaultValue: "More" })}
        {copied && (
          <span className="ml-2 text-[10px] text-success">
            {t("common.copied", { defaultValue: "Copied" })}
          </span>
        )}
      </Button>
      {open && items.length > 0 && (
        <div
          className="absolute bottom-full left-0 z-10 mb-1 min-w-[12rem] rounded-md border border-border bg-bg-panel py-1 shadow-lg"
          role="menu"
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className={cn(
                "block w-full px-3 py-1.5 text-left text-xs hover:bg-bg-hover",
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
            {t("profile.personalNickname", { defaultValue: "Personal nickname" })}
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
            {t("profile.privateNote", { defaultValue: "Private note (only you)" })}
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
