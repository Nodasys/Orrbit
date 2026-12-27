import {
  LINKED_ACCOUNT_PROVIDERS,
  type LinkedAccountDTO,
  type LinkedAccountProvider,
  type LinkedAccountProviderDTO,
  SOCKET_EVENTS,
} from "@orrbit/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { MediaSessionSnapshot } from "../../../../../preload/bridge-types.js";
import { api } from "../../../lib/api.js";
import { cn } from "../../../lib/cn.js";
import { config } from "../../../lib/config.js";
import { type ListeningChoices, sessionVerdict } from "../../../lib/listening.js";
import { identifyMediaApp, isMediaAppAllowed, type MediaApp } from "../../../lib/media-apps.js";
import { openExternalUrl } from "../../../lib/openExternal.js";
import { socketManager } from "../../../lib/socket.js";
import { getUserFacingErrorMessage } from "../../../lib/user-facing-error.js";
import { useAuthStore } from "../../../store/auth.js";
import { useListening, useListeningStore } from "../../../store/listening.js";
import { useSettingsStore } from "../../../store/settings.js";
import { useToastStore } from "../../../store/toast.js";
import { ListeningCard } from "../../connections/ProfileActivity.js";
import { PROVIDER_NAMES, ProviderLogo } from "../../connections/ProviderLogo.js";
import { Button } from "../../ui/Button.js";
import { Icon } from "../../ui/Icons.js";
import {
  ConfirmDialog,
  SelectRow,
  SettingsCard,
  SettingsSection,
  ToggleRow,
  UnavailableBanner,
} from "../SettingsControls.js";

function instanceHost(): string {
  try {
    return new URL(config.apiUrl).host;
  } catch {
    return "Orrbit";
  }
}

function useAudienceOptions() {
  const { t } = useTranslation();
  return [
    { value: "everyone", label: t("dm.privacy.everyone") },
    { value: "shared_workspace", label: t("dm.privacy.sharedWorkspace") },
    { value: "contacts", label: t("dm.privacy.contacts") },
    { value: "nobody", label: t("dm.privacy.nobody") },
  ];
}

/* ── Linked accounts ─────────────────────────────────────────────────────── */

function useLinkedAccounts() {
  const [providers, setProviders] = useState<LinkedAccountProviderDTO[] | null>(null);
  const [accounts, setAccounts] = useState<LinkedAccountDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [{ providers: nextProviders }, { accounts: nextAccounts }] = await Promise.all([
        api.listLinkedAccountProviders(),
        api.listMyLinkedAccounts(),
      ]);
      setProviders(nextProviders);
      setAccounts(nextAccounts);
      setError(null);
    } catch (cause) {
      setError(getUserFacingErrorMessage(cause));
    }
  }, []);

  useEffect(() => {
    void refresh();
    // Linking finishes in the browser: the server tells us, and coming back checks too.
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    const detach = socketManager.bindSocket("linked-accounts-settings", (socket) => {
      const onUpdated = () => void refresh();
      socket.on(SOCKET_EVENTS.LINKED_ACCOUNTS_UPDATED, onUpdated);
      return () => {
        socket.off(SOCKET_EVENTS.LINKED_ACCOUNTS_UPDATED, onUpdated);
      };
    });
    return () => {
      window.removeEventListener("focus", onFocus);
      detach();
    };
  }, [refresh]);

  return { providers, accounts, setAccounts, error, refresh };
}

function ProviderRow({
  provider,
  available,
  account,
  waiting,
  onLink,
  onToggle,
  onUnlink,
}: {
  provider: LinkedAccountProvider;
  available: boolean;
  account: LinkedAccountDTO | undefined;
  waiting: boolean;
  onLink: () => void;
  onToggle: (visible: boolean) => void;
  onUnlink: () => void;
}) {
  const { t } = useTranslation();
  const name = PROVIDER_NAMES[provider];
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-border-subtle bg-bg-raised p-3.5 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <ProviderLogo provider={provider} size={38} tile />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-content">{name}</p>
          {account ? (
            <button
              type="button"
              onClick={() => account.profileUrl && void openExternalUrl(account.profileUrl)}
              className="flex max-w-full items-center gap-1 truncate text-[12.5px] text-content-muted hover:text-content"
            >
              <span className="truncate">
                {account.displayName ? `${account.displayName} · ` : ""}
                {account.username}
              </span>
              {account.profileUrl && <Icon name="external" size={11} className="shrink-0" />}
            </button>
          ) : (
            <p className="text-[12.5px] text-content-faint">
              {!available
                ? t("connections.notConfigured")
                : waiting
                  ? t("connections.waiting")
                  : t(`connections.why.${provider}`)}
            </p>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {account ? (
          <>
            <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-content-muted">
              <input
                type="checkbox"
                checked={account.visible}
                onChange={(event) => onToggle(event.target.checked)}
                className="h-4 w-4 accent-[rgb(var(--color-brand))]"
              />
              {t("connections.showOnProfile")}
            </label>
            <Button size="sm" variant="ghost" onClick={onUnlink}>
              {t("connections.unlink")}
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            variant="subtle"
            disabled={!available}
            loading={waiting}
            onClick={onLink}
          >
            <Icon name="link" size={14} />
            {t("connections.link")}
          </Button>
        )}
      </div>
    </li>
  );
}

function LinkedAccountsSection() {
  const { t } = useTranslation();
  const { providers, accounts, setAccounts, error, refresh } = useLinkedAccounts();
  const [waiting, setWaiting] = useState<LinkedAccountProvider | null>(null);
  const [unlinkTarget, setUnlinkTarget] = useState<LinkedAccountDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const privacy = useSettingsStore((s) => s.preferenceDocument.privacy);
  const updatePreferenceSection = useSettingsStore((s) => s.updatePreferenceSection);
  const audienceOptions = useAudienceOptions();

  // A link that came through ends the wait.
  useEffect(() => {
    if (waiting && accounts?.some((account) => account.provider === waiting)) setWaiting(null);
  }, [accounts, waiting]);

  const link = async (provider: LinkedAccountProvider) => {
    try {
      const { url } = await api.startAccountLink(provider);
      setWaiting(provider);
      const opened = await openExternalUrl(url);
      if (!opened) setWaiting(null);
      // The sign-in link lasts 10 minutes.
      window.setTimeout(
        () => setWaiting((current) => (current === provider ? null : current)),
        10 * 60_000,
      );
    } catch (cause) {
      useToastStore.getState().push(getUserFacingErrorMessage(cause), "error");
    }
  };

  const toggle = async (account: LinkedAccountDTO, visible: boolean) => {
    setAccounts(
      (list) => list?.map((it) => (it.id === account.id ? { ...it, visible } : it)) ?? null,
    );
    try {
      await api.setLinkedAccountVisible(account.id, visible);
    } catch (cause) {
      useToastStore.getState().push(getUserFacingErrorMessage(cause), "error");
      void refresh();
    }
  };

  const unlink = async () => {
    if (!unlinkTarget) return;
    setBusy(true);
    try {
      await api.unlinkAccount(unlinkTarget.id);
      setAccounts((list) => list?.filter((it) => it.id !== unlinkTarget.id) ?? null);
      setUnlinkTarget(null);
    } catch (cause) {
      useToastStore.getState().push(getUserFacingErrorMessage(cause), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsSection
      title={t("connections.accountsTitle")}
      description={t("connections.accountsDescription")}
      bare
    >
      {error && (
        <p role="alert" className="text-sm text-danger-fg">
          {error}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {LINKED_ACCOUNT_PROVIDERS.map((provider) => (
          <ProviderRow
            key={provider}
            provider={provider}
            available={providers?.find((p) => p.provider === provider)?.available ?? false}
            account={accounts?.find((account) => account.provider === provider)}
            waiting={waiting === provider}
            onLink={() => void link(provider)}
            onToggle={(visible) => {
              const account = accounts?.find((it) => it.provider === provider);
              if (account) void toggle(account, visible);
            }}
            onUnlink={() =>
              setUnlinkTarget(accounts?.find((it) => it.provider === provider) ?? null)
            }
          />
        ))}
      </ul>
      <SettingsCard>
        <SelectRow
          label={t("connections.whoCanSeeAccounts")}
          value={privacy.whoCanSeeConnections ?? "shared_workspace"}
          options={audienceOptions}
          onChange={(whoCanSeeConnections) =>
            void updatePreferenceSection("privacy", {
              whoCanSeeConnections: whoCanSeeConnections as typeof privacy.whoCanSeeConnections,
            })
          }
        />
      </SettingsCard>
      <ConfirmDialog
        open={Boolean(unlinkTarget)}
        title={t("connections.unlinkTitle", {
          service: unlinkTarget ? PROVIDER_NAMES[unlinkTarget.provider] : "",
        })}
        description={t("connections.unlinkDescription")}
        confirmLabel={t("connections.unlink")}
        destructive
        loading={busy}
        onConfirm={() => void unlink()}
        onCancel={() => setUnlinkTarget(null)}
      />
    </SettingsSection>
  );
}

/* ── Listening activity ──────────────────────────────────────────────────── */

const VERDICT_TONE: Record<string, string> = {
  shared: "bg-success/15 text-success",
  "app-blocked": "bg-bg-hover text-content-muted",
  video: "bg-bg-hover text-content-muted",
  "not-playing": "bg-bg-hover text-content-faint",
  off: "bg-bg-hover text-content-faint",
};

function DetectedPlayers({
  sessions,
  choices,
  onChange,
}: {
  sessions: MediaSessionSnapshot[];
  choices: ListeningChoices;
  onChange: (app: MediaApp, allowed: boolean) => void;
}) {
  const { t } = useTranslation();
  const sharedTitle = useListeningStore((s) => s.sharing?.title ?? null);
  const players = useMemo(() => {
    const byKey = new Map<string, { app: MediaApp; sessions: MediaSessionSnapshot[] }>();
    for (const session of sessions) {
      const app = identifyMediaApp(session.appId, session.processName);
      const entry = byKey.get(app.key) ?? { app, sessions: [] };
      entry.sessions.push(session);
      byKey.set(app.key, entry);
    }
    return [...byKey.values()];
  }, [sessions]);

  if (players.length === 0) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-dashed border-border-subtle px-4 py-5 text-sm text-content-muted">
        <Icon name="music" size={18} className="shrink-0 text-content-faint" />
        {t("listening.noPlayers")}
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-2">
      {players.map(({ app, sessions: appSessions }) => {
        const allowed = isMediaAppAllowed(app, choices.listeningApps);
        const session = appSessions[0]!;
        const verdict = sessionVerdict(session, choices);
        const shown = verdict === null && sharedTitle === session.title ? "shared" : verdict;
        return (
          <li
            key={app.key}
            className="flex items-center gap-3 rounded-xl border border-border-subtle bg-bg-raised p-3"
          >
            <span
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg",
                app.kind === "music"
                  ? "bg-success/15 text-success"
                  : "bg-bg-hover text-content-muted",
              )}
            >
              {session.artwork ? (
                <img
                  src={session.artwork}
                  alt=""
                  draggable={false}
                  className="h-full w-full object-cover"
                />
              ) : (
                <Icon name={app.kind === "browser" ? "globe" : "music"} size={17} />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="truncate text-sm font-semibold text-content">{app.name}</p>
                {app.kind !== "music" && (
                  <span className="shrink-0 text-[11px] text-content-faint">
                    {t(`listening.kind.${app.kind}`)}
                  </span>
                )}
              </div>
              <p className="truncate text-xs text-content-muted">
                {session.artist ? `${session.title} · ${session.artist}` : session.title}
              </p>
            </div>
            {shown && (
              <span
                className={cn(
                  "hidden shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium sm:inline",
                  VERDICT_TONE[shown],
                )}
              >
                {t(`listening.verdict.${shown}`)}
              </span>
            )}
            <label className="flex shrink-0 cursor-pointer items-center gap-2 text-[12.5px] text-content-muted">
              <input
                type="checkbox"
                checked={allowed}
                onChange={(event) => onChange(app, event.target.checked)}
                className="h-4 w-4 accent-[rgb(var(--color-brand))]"
              />
              {t("listening.allow")}
            </label>
          </li>
        );
      })}
    </ul>
  );
}

function ListeningSection() {
  const { t } = useTranslation();
  const machine = useSettingsStore((s) => s.machine);
  const updateMachine = useSettingsStore((s) => s.updateMachine);
  const privacy = useSettingsStore((s) => s.preferenceDocument.privacy);
  const updatePreferenceSection = useSettingsStore((s) => s.updatePreferenceSection);
  const local = useListeningStore((s) => s.local);
  const selfId = useAuthStore((s) => s.user?.id ?? null);
  const selfListening = useListening(selfId);
  const audienceOptions = useAudienceOptions();
  const bridge = window.orrbit?.nowPlaying;

  // Watch while this page is open, so players can be chosen before sharing.
  useEffect(() => {
    if (!bridge) return;
    void bridge.setPreview(true).catch(() => undefined);
    return () => {
      void bridge.setPreview(false).catch(() => undefined);
    };
  }, [bridge]);

  if (!machine) return null;
  const choices: ListeningChoices = {
    listeningShareEnabled: machine.listeningShareEnabled === true,
    listeningIgnoreVideos: machine.listeningIgnoreVideos !== false,
    listeningShareArtwork: machine.listeningShareArtwork !== false,
    listeningApps: machine.listeningApps ?? {},
  };
  const supported = Boolean(bridge) && local.supported;

  return (
    <SettingsSection
      title={t("listening.sectionTitle")}
      description={t("listening.sectionDescription")}
    >
      {!supported ? (
        <UnavailableBanner
          title={t("listening.unsupportedTitle")}
          reason={t("listening.unsupportedReason")}
        />
      ) : (
        <>
          <ToggleRow
            label={t("listening.share")}
            description={t("listening.shareHint")}
            checked={choices.listeningShareEnabled}
            onChange={(listeningShareEnabled) => void updateMachine({ listeningShareEnabled })}
          />
          <ToggleRow
            label={t("listening.ignoreVideos")}
            description={t("listening.ignoreVideosHint")}
            checked={choices.listeningIgnoreVideos}
            onChange={(listeningIgnoreVideos) => void updateMachine({ listeningIgnoreVideos })}
          />
          <ToggleRow
            label={t("listening.shareArtwork")}
            description={t("listening.shareArtworkHint")}
            checked={choices.listeningShareArtwork !== false}
            onChange={(listeningShareArtwork) => void updateMachine({ listeningShareArtwork })}
          />
          <SelectRow
            label={t("listening.whoCanSee")}
            description={t("listening.whoCanSeeHint")}
            value={privacy.whoCanSeeListening ?? "shared_workspace"}
            options={audienceOptions}
            onChange={(whoCanSeeListening) =>
              void updatePreferenceSection("privacy", {
                whoCanSeeListening: whoCanSeeListening as typeof privacy.whoCanSeeListening,
              })
            }
          />
          <div className="settings-block">
            <p className="text-xs font-semibold uppercase tracking-wide text-content-faint">
              {t("listening.playersTitle")}
            </p>
            <DetectedPlayers
              sessions={local.sessions}
              choices={choices}
              onChange={(app, allowed) =>
                void updateMachine({
                  listeningApps: { ...choices.listeningApps, [app.key]: allowed },
                })
              }
            />
            <p className="text-xs text-content-faint">{t("listening.playersHint")}</p>
          </div>
          <div className="settings-block">
            <p className="text-xs font-semibold uppercase tracking-wide text-content-faint">
              {t("listening.previewTitle")}
            </p>
            {selfId && selfListening ? (
              <ListeningCard listening={selfListening} userId={selfId} />
            ) : (
              <p className="rounded-xl bg-bg-raised px-4 py-3 text-sm text-content-muted">
                {t(
                  choices.listeningShareEnabled
                    ? "listening.previewNothing"
                    : "listening.previewOff",
                )}
              </p>
            )}
          </div>
        </>
      )}
    </SettingsSection>
  );
}

/* ── Where the data goes ─────────────────────────────────────────────────── */

function DataNotice() {
  const { t } = useTranslation();
  const host = instanceHost();
  const items: Array<{ icon: "link" | "music" | "eyeOff"; title: string; body: string }> = [
    {
      icon: "link",
      title: t("connections.data.accountsTitle"),
      body: t("connections.data.accounts", { host }),
    },
    {
      icon: "music",
      title: t("connections.data.listeningTitle"),
      body: t("connections.data.listening", { host }),
    },
    {
      icon: "eyeOff",
      title: t("connections.data.controlTitle"),
      body: t("connections.data.control"),
    },
  ];
  return (
    <SettingsSection
      title={t("connections.data.title")}
      description={t("connections.data.description")}
      bare
    >
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li
            key={item.title}
            className="flex gap-3 rounded-xl border border-border-subtle bg-bg-raised p-3.5"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand">
              <Icon name={item.icon} size={15} />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-content">{item.title}</p>
              <p className="mt-0.5 text-[13px] leading-relaxed text-content-muted">{item.body}</p>
            </div>
          </li>
        ))}
      </ul>
    </SettingsSection>
  );
}

export function ConnectionsSection() {
  return (
    <>
      <LinkedAccountsSection />
      <ListeningSection />
      <DataNotice />
    </>
  );
}
