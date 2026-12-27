import type { ContactDTO, DmConversationListItemDTO, DmUserSummaryDTO } from "@orrbit/shared";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { CreateWorkspaceModal } from "../components/modals/CreateWorkspaceModal.js";
import { JoinWorkspaceModal } from "../components/modals/JoinWorkspaceModal.js";
import { Avatar } from "../components/ui/Avatar.js";
import { Button } from "../components/ui/Button.js";
import { Icon, type IconName } from "../components/ui/Icons.js";
import i18n from "../i18n/index.js";
import { api } from "../lib/api.js";
import { cn, colorFromString, initials } from "../lib/cn.js";
import { visibleDmPresence } from "../lib/dm-presence.js";
import {
  assertFriendlyNotificationLabel,
  notificationIcon,
  notificationTitleParts,
} from "../lib/notification-ui.js";
import { outbox } from "../lib/outbox.js";
import { useAuthStore } from "../store/auth.js";
import { useChatStore } from "../store/chat.js";
import { useConnectionStore } from "../store/connection.js";
import { dmConversationTitle, useDmStore } from "../store/dm.js";
import { useNotificationStore } from "../store/notifications.js";
import { usePresenceStore, useSelfPresence } from "../store/presence.js";
import { newTabClickProps } from "../store/tabs.js";
import { useToastStore } from "../store/toast.js";
import { useUiStore } from "../store/ui.js";
import { useUserProfileStore } from "../store/userProfile.js";

type PeopleFilter = "online" | "all" | "pending" | "blocked";
type MessageFilter = "all" | "unread" | "drafts" | "requests";

function displayName(user: DmUserSummaryDTO): string {
  return user.nickname || user.displayName || user.username;
}

/** Short localized relative time ("5 min", "hier", "12 déc."). */
function formatRelativeTime(dateInput?: string | null): string {
  if (!dateInput) return "";
  const date = new Date(dateInput);
  if (Number.isNaN(date.getTime())) return "";
  const locale = i18n.language || undefined;
  const diffMins = Math.round((Date.now() - date.getTime()) / 60_000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "narrow" });
  if (diffMins < 1) return rtf.format(0, "second");
  if (diffMins < 60) return rtf.format(-diffMins, "minute");
  const diffHours = Math.round(diffMins / 60);
  if (diffHours < 24) return rtf.format(-diffHours, "hour");
  const diffDays = Math.round(diffHours / 24);
  if (diffDays < 7) return rtf.format(-diffDays, "day");
  return date.toLocaleDateString(locale, { month: "short", day: "numeric" });
}

function getGreetingKey(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return "home.greetingMorning";
  if (hour >= 12 && hour < 18) return "home.greetingAfternoon";
  return "home.greetingEvening";
}

function Card({
  title,
  icon,
  action,
  children,
  className,
}: {
  title: string;
  icon: IconName;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border-subtle bg-bg-raised",
        className,
      )}
    >
      <header className="flex min-h-[52px] items-center gap-2.5 px-5 pt-4 pb-2">
        <Icon name={icon} size={16} className="shrink-0 text-content-faint" />
        <h2 className="min-w-0 flex-1 truncate text-[14px] font-semibold text-content">{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string; count?: number }>;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="scrollbar-none flex items-center gap-0.5 overflow-x-auto rounded-lg bg-bg p-0.5"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors",
              active
                ? "bg-bg-hover text-content shadow-sm"
                : "text-content-faint hover:text-content-muted",
            )}
          >
            {option.label}
            {option.count ? (
              <span
                className={cn(
                  "rounded-full px-1.5 text-[10.5px] font-semibold tabular-nums",
                  active ? "bg-brand/15 text-brand" : "bg-bg-hover text-content-faint",
                )}
              >
                {option.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

function SearchField({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <label
      className={cn(
        "flex h-8 items-center gap-2 rounded-lg border border-border-subtle bg-bg px-2.5 text-content-faint transition-colors focus-within:border-brand/50",
        className,
      )}
    >
      <Icon name="search" size={13} />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="min-w-0 flex-1 bg-transparent text-[12.5px] text-content outline-none placeholder:text-content-faint"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label={t("common.clear")}
          className="rounded p-0.5 hover:text-content"
        >
          <Icon name="close" size={12} />
        </button>
      )}
    </label>
  );
}

function EmptyState({ icon, text }: { icon: IconName; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-10 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-bg-hover text-content-faint">
        <Icon name={icon} size={19} />
      </span>
      <p className="max-w-[16rem] text-[12.5px] text-content-faint">{text}</p>
    </div>
  );
}

interface OverviewItem {
  id: string;
  icon: IconName;
  value: number;
  label: string;
  tone: string;
  onClick: () => void;
}

export function HomeView() {
  const { t } = useTranslation();
  const currentUser = useAuthStore((state) => state.user);
  const conversations = useDmStore((state) => state.conversations);
  const loadConversations = useDmStore((state) => state.loadConversations);
  const openConversation = useDmStore((state) => state.openConversation);
  const resolveOrCreateDirect = useDmStore((state) => state.resolveOrCreateDirect);
  const summary = useNotificationStore((state) => state.summary);
  const notifications = useNotificationStore((state) => state.items);
  const markAllRead = useNotificationStore((state) => state.markAllRead);
  const openNotification = useNotificationStore((state) => state.openNotification);
  const pushToast = useToastStore((state) => state.push);

  const [filter, setFilter] = useState<PeopleFilter>("online");
  const [msgFilter, setMsgFilter] = useState<MessageFilter>("all");
  const [searchMsgQuery, setSearchMsgQuery] = useState("");
  const [searchPeopleQuery, setSearchPeopleQuery] = useState("");
  const [contacts, setContacts] = useState<ContactDTO[]>([]);
  const [incoming, setIncoming] = useState<ContactDTO[]>([]);
  const [outgoing, setOutgoing] = useState<ContactDTO[]>([]);
  const [blocked, setBlocked] = useState<DmUserSummaryDTO[]>([]);
  const [loadingPeople, setLoadingPeople] = useState(true);
  const [actionId, setActionId] = useState<string | null>(null);
  const [metrics, setMetrics] = useState(() => outbox.getMetrics());
  const presenceTick = usePresenceStore((state) => state.presenceMap);
  const workspaces = useChatStore((state) => state.workspaces);
  const workspaceBadges = useNotificationStore((state) => state.summary.workspaces);
  const [createWorkspaceOpen, setCreateWorkspaceOpen] = useState(false);
  const [joinWorkspaceOpen, setJoinWorkspaceOpen] = useState(false);

  const refreshPeople = useCallback(async () => {
    setLoadingPeople(true);
    try {
      const [contactPage, blockPage] = await Promise.all([
        api.listDmContacts(),
        api.listDmBlocks(),
      ]);
      setContacts(contactPage.contacts);
      setIncoming(contactPage.incoming);
      setOutgoing(contactPage.outgoing);
      setBlocked(blockPage.blocked);
    } catch {
      // Offline, the connection banner already says so.
      if (useConnectionStore.getState().phase === "connected") {
        pushToast(t("home.peopleLoadError"), "error");
      }
    } finally {
      setLoadingPeople(false);
    }
  }, [pushToast, t]);

  useEffect(() => {
    void loadConversations("all");
    void refreshPeople();
    return outbox.subscribe(() => setMetrics(outbox.getMetrics()));
  }, [loadConversations, refreshPeople]);

  const livePresence = useCallback(
    (user: DmUserSummaryDTO) =>
      presenceTick[user.id]?.presenceStatus ?? visibleDmPresence(user.presenceStatus),
    [presenceTick],
  );

  const onlineContactsCount = useMemo(
    () => contacts.filter((c) => livePresence(c.user) === "online").length,
    [contacts, livePresence],
  );

  const people = useMemo(() => {
    let list: Array<{ user: DmUserSummaryDTO; contact: ContactDTO | null }> = [];
    if (filter === "blocked") {
      list = blocked.map((user) => ({ user, contact: null }));
    } else if (filter === "pending") {
      list = [...incoming, ...outgoing].map((contact) => ({ user: contact.user, contact }));
    } else {
      list = contacts
        .filter((contact) => filter === "all" || livePresence(contact.user) === "online")
        .map((contact) => ({ user: contact.user, contact }));
    }
    const q = searchPeopleQuery.toLowerCase().trim();
    if (q) {
      list = list.filter(
        ({ user }) =>
          user.displayName?.toLowerCase().includes(q) ||
          user.username.toLowerCase().includes(q) ||
          user.nickname?.toLowerCase().includes(q),
      );
    }
    return list;
  }, [blocked, contacts, filter, incoming, outgoing, livePresence, searchPeopleQuery]);

  const act = async (id: string, action: () => Promise<unknown>) => {
    setActionId(id);
    try {
      await action();
      await refreshPeople();
    } finally {
      setActionId(null);
    }
  };

  const activeConversations = useMemo(
    () => conversations.filter((c) => !c.archivedAt),
    [conversations],
  );
  const unreadDms = useMemo(
    () => activeConversations.reduce((count, c) => count + c.unreadCount, 0),
    [activeConversations],
  );
  const draftCount = activeConversations.filter((c) => Boolean(c.draftPreview)).length;
  const requestCount = activeConversations.filter((c) => c.isRequest).length;

  const filteredConversations = useMemo(() => {
    let list = activeConversations;
    if (msgFilter === "unread") list = list.filter((c) => c.unreadCount > 0);
    else if (msgFilter === "drafts") list = list.filter((c) => Boolean(c.draftPreview));
    else if (msgFilter === "requests") list = list.filter((c) => c.isRequest);
    const q = searchMsgQuery.toLowerCase().trim();
    if (q) {
      list = list.filter(
        (c) =>
          dmConversationTitle(c).toLowerCase().includes(q) ||
          (c.lastMessage?.content?.toLowerCase() ?? "").includes(q),
      );
    }
    return list.slice(0, 8);
  }, [activeConversations, msgFilter, searchMsgQuery]);

  const userName = currentUser?.displayName || currentUser?.username || "";
  const { effectiveStatus: userPresence } = useSelfPresence();
  const importantCount = summary.importantUnreadCount;

  const overview: OverviewItem[] = [
    {
      id: "unread",
      icon: "message",
      value: unreadDms,
      label: t("home.overview.unread", { count: unreadDms }),
      tone: "text-brand bg-brand/15",
      onClick: () => setMsgFilter("unread"),
    },
    {
      id: "important",
      icon: "bell",
      value: importantCount,
      label: t("home.overview.important", { count: importantCount }),
      tone: "text-violet-400 bg-violet-500/15",
      onClick: () => useNotificationStore.getState().setPanelOpen(true),
    },
    {
      id: "requests",
      icon: "userPlus",
      value: incoming.length,
      label: t("home.overview.requests", { count: incoming.length }),
      tone: "text-warning bg-warning/15",
      onClick: () => setFilter("pending"),
    },
    {
      id: "online",
      icon: "user",
      value: onlineContactsCount,
      label: t("home.overview.online", { count: onlineContactsCount }),
      tone: "text-success bg-success/15",
      onClick: () => setFilter("online"),
    },
  ];
  if (metrics.failed > 0) {
    overview.splice(3, 0, {
      id: "failed",
      icon: "alert",
      value: metrics.failed,
      label: t("home.overview.failed", { count: metrics.failed }),
      tone: "text-danger bg-danger/15",
      onClick: () => useUiStore.getState().selectDm(null),
    });
  }

  const pendingTotal = unreadDms + importantCount + incoming.length + metrics.failed;
  const summaryLine =
    pendingTotal === 0
      ? t("home.allCaughtUp")
      : overview
          .filter((item) => item.value > 0 && item.id !== "online")
          .map((item) => `${item.value} ${item.label}`)
          .join(" · ");

  const today = new Date().toLocaleDateString(i18n.language || undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  const activateWorkspace = async (workspaceId: string) => {
    await useChatStore.getState().selectWorkspace(workspaceId);
    const channelId = useChatStore.getState().activeChannelId;
    if (channelId) useUiStore.getState().selectChannel(channelId);
    else useUiStore.setState({ activeView: "workspace" });
  };

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg-panel">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[1200px] space-y-6 px-4 py-6 md:px-6 md:py-7 lg:px-10 lg:py-9">
          {workspaces.length === 0 && (
            <section
              aria-label={t("home.noWorkspaceTitle")}
              className="animate-pop-in rounded-2xl border border-brand/25 bg-gradient-to-br from-brand/[0.08] to-transparent p-6"
            >
              <h2 className="text-lg font-semibold text-content">{t("home.noWorkspaceTitle")}</h2>
              <p className="mt-1 max-w-xl text-sm text-content-muted">
                {t("home.noWorkspaceDescription")}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button onClick={() => setCreateWorkspaceOpen(true)}>
                  {t("home.createWorkspace")}
                </Button>
                <Button variant="subtle" onClick={() => setJoinWorkspaceOpen(true)}>
                  {t("home.joinWorkspace")}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => useUiStore.getState().openSettings("account.myAccount")}
                >
                  {t("home.openSettings")}
                </Button>
              </div>
            </section>
          )}

          {/* Greeting */}
          <header className="flex animate-fade-in flex-wrap items-center justify-between gap-5">
            <div className="flex min-w-0 items-center gap-4">
              <button
                type="button"
                onClick={() =>
                  currentUser?.id && useUserProfileStore.getState().openFullProfile(currentUser.id)
                }
                className="shrink-0 rounded-full transition-transform duration-200 hover:scale-105"
                aria-label={t("home.openProfile", { name: userName })}
              >
                <Avatar
                  name={userName}
                  avatarUrl={currentUser?.avatarUrl}
                  size={56}
                  status={userPresence}
                />
              </button>
              <div className="min-w-0">
                <p className="text-[12.5px] font-medium capitalize text-content-faint">{today}</p>
                <h1 className="truncate text-[26px] font-bold leading-tight tracking-tight text-content">
                  {t(getGreetingKey(), { name: userName })}
                </h1>
                <p
                  className={cn(
                    "mt-0.5 flex items-center gap-1.5 text-[13.5px]",
                    pendingTotal === 0 ? "text-success" : "text-content-muted",
                  )}
                >
                  {pendingTotal === 0 && <Icon name="check" size={14} />}
                  <span className="truncate">{summaryLine}</span>
                </p>
              </div>
            </div>
            <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-2 max-md:shrink">
              {(unreadDms > 0 || importantCount > 0) && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void markAllRead()}
                  className="text-content-muted"
                >
                  <Icon name="check" size={14} />
                  {t("home.markAllRead")}
                </Button>
              )}
              <Button
                size="sm"
                variant="subtle"
                onClick={() => {
                  useUiStore.getState().selectDm(null);
                  useUiStore.getState().setDmCreateGroupOpen(true);
                }}
              >
                <Icon name="team" size={15} />
                {t("dm.group.create.title")}
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  useUiStore.getState().selectDm(null);
                  useUiStore.getState().setDmSearchOpen(true);
                }}
                className="shadow-sm shadow-brand/20"
              >
                <Icon name="plus" size={15} />
                {t("home.newMessage")}
              </Button>
            </div>
          </header>

          {/* Overview strip */}
          <section
            aria-label={t("home.activity")}
            className="grid animate-fade-in grid-cols-2 overflow-hidden rounded-2xl border border-border-subtle bg-bg-raised md:grid-flow-col md:auto-cols-fr md:grid-cols-none"
          >
            {overview.map((item, index) => (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className={cn(
                  "group flex items-center gap-3.5 px-5 py-4 text-left transition-colors hover:bg-bg-hover/60",
                  index > 0 && "md:border-l md:border-border-subtle",
                  index > 1 && "border-t border-border-subtle md:border-t-0",
                  index % 2 === 1 && "border-l border-border-subtle",
                )}
              >
                <span
                  className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-105",
                    item.value > 0 ? item.tone : "bg-bg-hover text-content-faint",
                  )}
                >
                  <Icon name={item.icon} size={18} />
                </span>
                <span className="min-w-0">
                  <span
                    className={cn(
                      "block text-[22px] font-bold leading-6 tabular-nums",
                      item.value > 0 ? "text-content" : "text-content-faint",
                    )}
                  >
                    {item.value}
                  </span>
                  <span className="block truncate text-[12px] text-content-faint">
                    {item.label}
                  </span>
                </span>
              </button>
            ))}
          </section>

          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            {/* Left column */}
            <div className="min-w-0 space-y-6">
              <Card
                title={t("home.recentMessages")}
                icon="message"
                action={
                  <button
                    type="button"
                    className="flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium text-content-muted transition-colors hover:bg-bg-hover hover:text-content"
                    onClick={() => useUiStore.getState().selectDm(null)}
                  >
                    {t("home.openMessages")}
                    <Icon name="chevron" size={12} />
                  </button>
                }
              >
                <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
                  <Segmented
                    label={t("home.recentMessages")}
                    value={msgFilter}
                    onChange={setMsgFilter}
                    options={[
                      { value: "all", label: t("home.filterAll") },
                      { value: "unread", label: t("home.filterUnread"), count: unreadDms },
                      { value: "drafts", label: t("home.filterDrafts"), count: draftCount },
                      { value: "requests", label: t("home.filterRequests"), count: requestCount },
                    ]}
                  />
                  <SearchField
                    value={searchMsgQuery}
                    onChange={setSearchMsgQuery}
                    placeholder={t("home.searchMessagesPlaceholder")}
                    className="ml-auto w-full sm:w-56"
                  />
                </div>
                {filteredConversations.length > 0 ? (
                  <ul className="px-2 pb-2">
                    {filteredConversations.map((conversation) => (
                      <ConversationRow
                        key={conversation.id}
                        conversation={conversation}
                        onOpen={() => openConversation(conversation.id)}
                      />
                    ))}
                  </ul>
                ) : (
                  <EmptyState icon="message" text={t("home.noRecentMessages")} />
                )}
              </Card>

              <Card
                title={t("home.activityStream")}
                icon="activity"
                action={
                  notifications.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => useNotificationStore.getState().setPanelOpen(true)}
                      className="flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium text-content-muted transition-colors hover:bg-bg-hover hover:text-content"
                    >
                      {t("home.openMessages")}
                      <Icon name="chevron" size={12} />
                    </button>
                  ) : null
                }
              >
                {notifications.length > 0 ? (
                  <ul className="px-2 pb-2">
                    {notifications.slice(0, 5).map((item) => {
                      const parts = notificationTitleParts(item);
                      const kind = t(`notifications.kinds.${parts.kindKey}`);
                      if (!assertFriendlyNotificationLabel(kind)) return null;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => void openNotification(item)}
                            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-bg-hover"
                          >
                            <span
                              className={cn(
                                "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                                item.readAt
                                  ? "bg-bg-hover text-content-faint"
                                  : "bg-brand/15 text-brand",
                              )}
                            >
                              <Icon name={notificationIcon(item.type)} size={15} />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-2">
                                <span className="truncate text-[13px] font-medium text-content">
                                  {parts.actor ?? kind}
                                </span>
                                {parts.actor && (
                                  <span className="truncate text-[12px] text-content-faint">
                                    {kind}
                                  </span>
                                )}
                              </span>
                              {parts.preview && (
                                <span className="block truncate text-[12.5px] text-content-muted">
                                  {parts.preview}
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 text-[11.5px] text-content-faint">
                              {formatRelativeTime(item.createdAt)}
                            </span>
                            {!item.readAt && (
                              <span className="h-2 w-2 shrink-0 rounded-full bg-brand" />
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <EmptyState icon="activity" text={t("home.noActivity")} />
                )}
              </Card>
            </div>

            {/* Right column */}
            <div className="min-w-0 space-y-6">
              {workspaces.length > 0 && (
                <Card
                  title={t("home.workspaces")}
                  icon="folder"
                  action={
                    <button
                      type="button"
                      onClick={() => setCreateWorkspaceOpen(true)}
                      aria-label={t("home.createWorkspace")}
                      title={t("home.createWorkspace")}
                      className="flex h-7 w-7 items-center justify-center rounded-md text-content-faint transition-colors hover:bg-bg-hover hover:text-content"
                    >
                      <Icon name="plus" size={14} />
                    </button>
                  }
                >
                  <ul className="px-2 pb-2">
                    {workspaces.map((workspace) => {
                      const badge = workspaceBadges[workspace.id];
                      return (
                        <li key={workspace.id}>
                          <button
                            type="button"
                            {...newTabClickProps(() => activateWorkspace(workspace.id))}
                            className="group flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-bg-hover"
                          >
                            <span
                              className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl text-[12px] font-bold text-white transition-[border-radius] duration-200 group-hover:rounded-lg"
                              style={
                                workspace.iconUrl
                                  ? undefined
                                  : { backgroundColor: colorFromString(workspace.name) }
                              }
                            >
                              {workspace.iconUrl ? (
                                <img
                                  src={workspace.iconUrl}
                                  alt=""
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                initials(workspace.name)
                              )}
                            </span>
                            <span
                              className={cn(
                                "min-w-0 flex-1 truncate text-[13.5px]",
                                badge?.hasUnread
                                  ? "font-semibold text-content"
                                  : "font-medium text-content-muted",
                              )}
                            >
                              {workspace.name}
                            </span>
                            {badge && badge.importantCount > 0 ? (
                              <span className="rounded-full bg-danger px-1.5 text-[10.5px] font-bold leading-[18px] text-white">
                                {badge.importantCount}
                              </span>
                            ) : badge?.hasUnread ? (
                              <span className="h-2 w-2 rounded-full bg-content" />
                            ) : (
                              <Icon
                                name="chevron"
                                size={12}
                                className="text-content-faint opacity-0 transition-opacity group-hover:opacity-100"
                              />
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="border-t border-border-subtle px-5 py-2.5">
                    <button
                      type="button"
                      onClick={() => setJoinWorkspaceOpen(true)}
                      className="text-[12px] font-medium text-content-faint transition-colors hover:text-content"
                    >
                      {t("home.joinWorkspace")}
                    </button>
                  </div>
                </Card>
              )}

              <Card title={t("home.people")} icon="user">
                <div className="space-y-2 px-5 pb-3">
                  <Segmented
                    label={t("home.people")}
                    value={filter}
                    onChange={setFilter}
                    options={[
                      {
                        value: "online",
                        label: t("home.filters.online"),
                        count: onlineContactsCount,
                      },
                      { value: "all", label: t("home.filters.all") },
                      {
                        value: "pending",
                        label: t("home.filters.pending"),
                        count: incoming.length + outgoing.length,
                      },
                      { value: "blocked", label: t("home.filters.blocked") },
                    ]}
                  />
                  <SearchField
                    value={searchPeopleQuery}
                    onChange={setSearchPeopleQuery}
                    placeholder={t("home.searchContactsPlaceholder")}
                  />
                </div>
                {loadingPeople ? (
                  <div className="space-y-2 px-5 pb-5">
                    {[0, 1, 2].map((index) => (
                      <div key={index} className="flex animate-pulse items-center gap-3">
                        <span className="h-9 w-9 rounded-full bg-bg-hover" />
                        <span className="h-3 flex-1 rounded bg-bg-hover" />
                      </div>
                    ))}
                  </div>
                ) : people.length > 0 ? (
                  <ul className="max-h-[420px] overflow-y-auto px-2 pb-2">
                    {people.map(({ user, contact }) => {
                      const status = livePresence(user);
                      const pendingIncoming = contact?.direction === "incoming";
                      const pendingOutgoing = contact?.direction === "outgoing";
                      return (
                        <li
                          key={`${filter}:${user.id}`}
                          className="group flex items-center gap-3 rounded-xl px-3 py-2 transition-colors hover:bg-bg-hover"
                        >
                          <button
                            type="button"
                            aria-label={t("home.openProfile", { name: displayName(user) })}
                            onClick={() => useUserProfileStore.getState().openFullProfile(user.id)}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left"
                          >
                            <Avatar
                              name={displayName(user)}
                              avatarUrl={user.avatarUrl}
                              size={34}
                              status={status ?? undefined}
                            />
                            <span className="min-w-0">
                              <span className="block truncate text-[13px] font-medium text-content">
                                {displayName(user)}
                              </span>
                              <span className="block truncate text-[11.5px] text-content-faint">
                                {pendingIncoming
                                  ? t("home.incomingRequest")
                                  : pendingOutgoing
                                    ? t("home.requestSent")
                                    : status
                                      ? t(`presence.${status}`)
                                      : t("home.statusHidden")}
                              </span>
                            </span>
                          </button>
                          <div className="flex shrink-0 items-center gap-1">
                            {filter === "blocked" ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                loading={actionId === user.id}
                                onClick={() => void act(user.id, () => api.unblockDmUser(user.id))}
                                className="h-7 px-2 text-xs"
                              >
                                {t("profile.unblock")}
                              </Button>
                            ) : pendingIncoming && contact ? (
                              <>
                                <Button
                                  size="sm"
                                  loading={actionId === contact.id}
                                  onClick={() =>
                                    void act(contact.id, () => api.acceptDmContact(contact.id))
                                  }
                                  className="h-7 px-2.5 text-xs"
                                >
                                  {t("dm.userSearch.accept")}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={actionId === contact.id}
                                  onClick={() =>
                                    void act(contact.id, () => api.declineDmContact(contact.id))
                                  }
                                  className="h-7 px-2 text-xs"
                                >
                                  {t("dm.userSearch.decline")}
                                </Button>
                              </>
                            ) : pendingOutgoing && contact ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                loading={actionId === contact.id}
                                onClick={() =>
                                  void act(contact.id, () => api.cancelDmContact(contact.id))
                                }
                                className="h-7 px-2 text-xs"
                              >
                                {t("dm.userSearch.cancelRequest")}
                              </Button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void resolveOrCreateDirect(user.id)}
                                aria-label={t("members.sendMessage", { name: displayName(user) })}
                                title={t("members.sendMessage", { name: displayName(user) })}
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-content-faint opacity-0 transition-[opacity,background-color,color] hover:bg-brand/10 hover:text-brand focus-visible:opacity-100 group-hover:opacity-100"
                              >
                                <Icon name="message" size={15} />
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <EmptyState icon="user" text={t(`home.empty.${filter}`)} />
                )}
              </Card>
            </div>
          </div>
        </div>
      </div>
      <CreateWorkspaceModal
        open={createWorkspaceOpen}
        onClose={() => setCreateWorkspaceOpen(false)}
      />
      <JoinWorkspaceModal open={joinWorkspaceOpen} onClose={() => setJoinWorkspaceOpen(false)} />
    </main>
  );
}

function ConversationRow({
  conversation,
  onOpen,
}: {
  conversation: DmConversationListItemDTO;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const title = dmConversationTitle(conversation);
  const status = visibleDmPresence(conversation.peer?.presenceStatus ?? null);
  const unread = conversation.unreadCount > 0;
  return (
    <li>
      <button
        type="button"
        {...newTabClickProps(onOpen)}
        className="group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-bg-hover"
      >
        <Avatar
          name={title}
          avatarUrl={conversation.peer?.avatarUrl ?? conversation.iconUrl}
          size={40}
          status={status ?? undefined}
          className="shrink-0"
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span
              className={cn(
                "truncate text-[13.5px]",
                unread ? "font-semibold text-content" : "font-medium text-content",
              )}
            >
              {title}
            </span>
            {conversation.isRequest && (
              <span className="shrink-0 rounded-md bg-warning/15 px-1.5 text-[10.5px] font-semibold leading-4 text-warning">
                {t("home.request")}
              </span>
            )}
            <span className="ml-auto shrink-0 text-[11.5px] text-content-faint">
              {formatRelativeTime(conversation.lastMessage?.createdAt || conversation.updatedAt)}
            </span>
          </span>
          <span className="mt-0.5 flex items-center gap-2">
            <span
              className={cn(
                "min-w-0 flex-1 truncate text-[12.5px]",
                conversation.draftPreview
                  ? "text-brand"
                  : unread
                    ? "text-content"
                    : "text-content-faint",
              )}
            >
              {conversation.draftPreview
                ? t("dm.draftPreview", { preview: conversation.draftPreview })
                : conversation.lastMessage?.content || t("dm.noMessages")}
            </span>
            {unread && (
              <span className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-brand px-1.5 text-[10.5px] font-bold text-brand-fg">
                {conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}
              </span>
            )}
          </span>
        </span>
      </button>
    </li>
  );
}
