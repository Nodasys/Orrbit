import type { CompactProfileDTO, ProfileAvailableAction } from "@orrbit/shared";
import { type ReactNode, useEffect, useState } from "react";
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

export function ProfileBadges({ profile }: { profile: CompactProfileDTO }) {
  const { t } = useTranslation();
  if (profile.badges.length === 0 && profile.roles.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {profile.badges.map((badge) => (
        <span
          key={badge.id}
          className="rounded-full bg-brand/15 px-2 py-0.5 text-[11px] font-medium text-brand"
        >
          {t(badge.labelKey, { defaultValue: badge.id })}
        </span>
      ))}
      {profile.roles.map((role) => (
        <span
          key={role.id}
          title={role.description ?? undefined}
          className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-bg-raised px-2 py-0.5 text-[11px] font-medium capitalize text-content-muted"
        >
          <span
            aria-hidden
            className="h-2 w-2 rounded-full bg-content-faint"
            style={role.color ? { backgroundColor: role.color } : undefined}
          />
          {role.name}
        </span>
      ))}
    </div>
  );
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
        "flex h-9 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg text-[13px] font-semibold transition-colors",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
        primary
          ? "min-w-0 flex-1 bg-brand px-3 text-white hover:bg-brand/90"
          : "w-9 border border-border-subtle bg-bg-raised text-content-muted hover:bg-bg-hover hover:text-content",
      )}
    >
      <Icon name={icon} size={16} />
      {primary && <span className="truncate">{label}</span>}
    </button>
  );
}

function SecondaryButton({
  children,
  onClick,
  accent,
}: {
  children: ReactNode;
  onClick: () => void;
  accent?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex h-8 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors",
        "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
        accent
          ? "bg-brand/15 text-brand hover:bg-brand/25"
          : "border border-border-subtle text-content-muted hover:bg-bg-hover hover:text-content",
      )}
    >
      {children}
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

  const secondary: ReactNode[] = [];
  if (hasAction(profile, "ADD_CONTACT")) {
    secondary.push(
      <SecondaryButton
        key="add"
        onClick={() =>
          void run(async () => {
            await api.sendDmContactRequest(profile.id);
          })
        }
      >
        <Icon name="userPlus" size={14} />
        {t("profile.addContact")}
      </SecondaryButton>,
    );
  }
  if (hasAction(profile, "ACCEPT_CONTACT")) {
    secondary.push(
      <SecondaryButton
        key="accept"
        accent
        onClick={() =>
          void run(async () => {
            const list = await api.listDmContacts();
            const incoming = list.incoming.find((c) => c.user.id === profile.id);
            if (incoming) await api.acceptDmContact(incoming.id);
          })
        }
      >
        <Icon name="check" size={14} />
        {t("profile.acceptContact")}
      </SecondaryButton>,
    );
  }
  if (hasAction(profile, "UNBLOCK")) {
    secondary.push(
      <SecondaryButton
        key="unblock"
        onClick={() =>
          void run(async () => {
            await api.unblockDmUser(profile.id);
          })
        }
      >
        {t("profile.unblock")}
      </SecondaryButton>,
    );
  }
  if (compact && hasAction(profile, "VIEW_FULL_PROFILE")) {
    secondary.push(
      <SecondaryButton key="full" onClick={() => openFull(profile.id)}>
        <Icon name="user" size={14} />
        {t("profile.viewFull")}
      </SecondaryButton>,
    );
  }

  return (
    <div className="space-y-1.5">
      {hasAction(profile, "EDIT_PROFILE") && (
        <Button
          variant="primary"
          size="sm"
          className="h-9 w-full justify-center"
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

      {secondary.length > 0 && <div className="flex gap-1.5">{secondary}</div>}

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

  const dangerStart = items.findIndex((item) => item.danger);

  return (
    <div className="relative shrink-0">
      <button
        type="button"
        className={cn(
          "flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-bg-panel text-content-muted transition-colors",
          "hover:bg-bg-hover hover:text-content focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
          open && "bg-bg-hover text-content",
        )}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={t("profile.more")}
        title={t("profile.more")}
      >
        <Icon name="more" size={16} />
      </button>
      {copied && (
        <span className="pointer-events-none absolute right-0 top-full z-50 mt-1 whitespace-nowrap rounded-md bg-bg-raised px-2 py-1 text-[11px] font-medium text-success shadow-lg">
          {t("common.copied")}
        </span>
      )}
      {open && items.length > 0 && (
        <div
          className="absolute right-0 top-full z-50 mt-1 w-max min-w-[13rem] rounded-xl border border-border-subtle bg-bg-panel p-1 shadow-[0_12px_32px_rgba(0,0,0,0.35)]"
          role="menu"
        >
          {items.map((item, index) => (
            <div key={item.id}>
              {index === dangerStart && index > 0 && (
                <div aria-hidden className="mx-1 my-1 h-px bg-border-subtle" />
              )}
              <button
                type="button"
                role="menuitem"
                className={cn(
                  "block w-full whitespace-nowrap rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors",
                  item.danger ? "text-danger hover:bg-danger/10" : "text-content hover:bg-bg-hover",
                )}
                onClick={() => {
                  setOpen(false);
                  item.onClick();
                }}
              >
                {item.label}
              </button>
            </div>
          ))}
        </div>
      )}

      {nickOpen && (
        <InlineEditor
          label={t("profile.personalNickname")}
          onCancel={() => setNickOpen(false)}
          onSave={async () => {
            if (nickname.trim()) await api.setUserNickname(profile.id, nickname.trim());
            else await api.clearUserNickname(profile.id);
            setNickOpen(false);
            await refresh();
          }}
        >
          <input
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            className={EDITOR_FIELD}
            maxLength={64}
            autoFocus
          />
        </InlineEditor>
      )}

      {noteOpen && (
        <InlineEditor
          label={t("profile.privateNote")}
          onCancel={() => setNoteOpen(false)}
          onSave={async () => {
            if (note.trim()) await api.setUserPrivateNote(profile.id, note.trim());
            setNoteOpen(false);
            await refresh();
          }}
        >
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className={cn(EDITOR_FIELD, "resize-none")}
            rows={3}
            maxLength={1000}
            autoFocus
          />
        </InlineEditor>
      )}
    </div>
  );
}

const EDITOR_FIELD =
  "mt-1.5 w-full rounded-lg border border-border-subtle bg-bg px-2.5 py-1.5 text-[13px] text-content focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand";

function InlineEditor({
  label,
  children,
  onSave,
  onCancel,
}: {
  label: string;
  children: ReactNode;
  onSave: () => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="absolute right-0 top-full z-50 mt-1 w-72 rounded-xl border border-border-subtle bg-bg-panel p-3 shadow-[0_12px_32px_rgba(0,0,0,0.35)]">
      <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-content-faint">
        {label}
      </span>
      {children}
      <div className="mt-2.5 flex justify-end gap-1.5">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button size="sm" onClick={() => void onSave()}>
          {t("common.save")}
        </Button>
      </div>
    </div>
  );
}
