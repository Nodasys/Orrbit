import type { ContactDTO, DmUserSummaryDTO } from "@orrbit/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { TopBarActions } from "../components/layout/TopBarActions.js";
import { CreateWorkspaceModal } from "../components/modals/CreateWorkspaceModal.js";
import { JoinWorkspaceModal } from "../components/modals/JoinWorkspaceModal.js";
import { UserStatusMenu } from "../components/presence/UserStatusMenu.js";
import { GlobalSearchBar } from "../components/search/GlobalSearchBar.js";
import { Avatar } from "../components/ui/Avatar.js";
import { Button } from "../components/ui/Button.js";
import { Icon } from "../components/ui/Icons.js";
import { api } from "../lib/api.js";
import { cn } from "../lib/cn.js";
import { visibleDmPresence } from "../lib/dm-presence.js";
import { outbox } from "../lib/outbox.js";
import { useAuthStore } from "../store/auth.js";
import { useChatStore } from "../store/chat.js";
import { dmConversationTitle, useDmStore } from "../store/dm.js";
import { useNotificationStore } from "../store/notifications.js";
import { usePresenceStore } from "../store/presence.js";
import { newTabClickProps } from "../store/tabs.js";
import { useToastStore } from "../store/toast.js";
import { useUiStore } from "../store/ui.js";
import { useUserProfileStore } from "../store/userProfile.js";

type PeopleFilter = "online" | "all" | "pending" | "blocked";
type MessageFilter = "all" | "unread" | "drafts" | "requests";

function displayName(user: DmUserSummaryDTO): string {
  return user.nickname || user.displayName || user.username;
}

function formatRelativeTime(dateInput?: string | null): string {
  if (!dateInput) return "";
  const date = new Date(dateInput);
  if (isNaN(date.getTime())) return "";
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins}m`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function getGreetingKey(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return "home.greetingMorning";
  if (hour >= 12 && hour < 18) return "home.greetingAfternoon";
  return "home.greetingEvening";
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
      pushToast(t("home.peopleLoadError"), "error");
    } finally {
      setLoadingPeople(false);
    }
  }, [pushToast, t]);

  useEffect(() => {
    void loadConversations("all");
    void refreshPeople();
    return outbox.subscribe(() => setMetrics(outbox.getMetrics()));
  }, [loadConversations, refreshPeople]);

  const onlineContactsCount = useMemo(() => {
    return contacts.filter((c) => {
      const live = presenceTick[c.user.id]?.presenceStatus;
      return (live ?? visibleDmPresence(c.user.presenceStatus)) === "online";
    }).length;
  }, [contacts, presenceTick]);

  const people = useMemo(() => {
    let list: Array<{ user: DmUserSummaryDTO; contact: ContactDTO | null }> = [];
    if (filter === "blocked") {
      list = blocked.map((user) => ({ user, contact: null }));
    } else if (filter === "pending") {
      list = [...incoming, ...outgoing].map((contact) => ({
        user: contact.user,
        contact,
      }));
    } else {
      list = contacts
        .filter((contact) => {
          if (filter === "all") return true;
          const live = presenceTick[contact.user.id]?.presenceStatus;
          return (live ?? visibleDmPresence(contact.user.presenceStatus)) === "online";
        })
        .map((contact) => ({ user: contact.user, contact }));
    }

    if (searchPeopleQuery.trim()) {
      const q = searchPeopleQuery.toLowerCase().trim();
      list = list.filter(
        ({ user }) =>
          user.displayName?.toLowerCase().includes(q) ||
          user.username.toLowerCase().includes(q) ||
          user.nickname?.toLowerCase().includes(q),
      );
    }
    return list;
  }, [blocked, contacts, filter, incoming, outgoing, presenceTick, searchPeopleQuery]);

  const act = async (id: string, action: () => Promise<unknown>) => {
    setActionId(id);
    try {
      await action();
      await refreshPeople();
    } finally {
      setActionId(null);
    }
  };

  const unreadDms = useMemo(() => {
    return conversations.reduce((count, c) => count + c.unreadCount, 0);
  }, [conversations]);

  const draftCount = useMemo(() => {
    return conversations.filter((c) => Boolean(c.draftPreview)).length;
  }, [conversations]);

  const requestCount = useMemo(() => {
    return conversations.filter((c) => c.isRequest).length;
  }, [conversations]);

  const filteredConversations = useMemo(() => {
    let list = conversations.filter((c) => !c.archivedAt);
    if (msgFilter === "unread") {
      list = list.filter((c) => c.unreadCount > 0);
    } else if (msgFilter === "drafts") {
      list = list.filter((c) => Boolean(c.draftPreview));
    } else if (msgFilter === "requests") {
      list = list.filter((c) => c.isRequest);
    }

    if (searchMsgQuery.trim()) {
      const q = searchMsgQuery.toLowerCase().trim();
      list = list.filter((c) => {
        const title = dmConversationTitle(c).toLowerCase();
        const lastMsg = c.lastMessage?.content?.toLowerCase() ?? "";
        return title.includes(q) || lastMsg.includes(q);
      });
    }

    return list.slice(0, 10);
  }, [conversations, msgFilter, searchMsgQuery]);

  const unreadConversations = useMemo(() => {
    return conversations.filter((c) => !c.archivedAt && c.unreadCount > 0);
  }, [conversations]);

  const userName = currentUser?.displayName || currentUser?.username || "User";
  const userHandle = currentUser?.username ? `@${currentUser.username}` : "";
  const userPresence = "online";

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg-panel">
      {/* Top Navigation Header */}
      <header className="app-no-drag flex shrink-0 items-center gap-3 border-b border-border bg-bg-panel px-4 py-2.5 shadow-sm">
        <div className="min-w-0 flex-1">
          <GlobalSearchBar />
        </div>
        <TopBarActions />
        <div className="w-[240px] shrink-0">
          <UserStatusMenu preferredSide="bottom" align="end" bare />
        </div>
      </header>

      {/* Main Content Area */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6 lg:p-8">
        <div className="mx-auto max-w-7xl space-y-6">
          {workspaces.length === 0 && (
            <section
              aria-label={t("home.noWorkspaceTitle")}
              className="rounded-2xl border border-border bg-bg-raised p-5 md:p-6"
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
              <CreateWorkspaceModal
                open={createWorkspaceOpen}
                onClose={() => setCreateWorkspaceOpen(false)}
              />
              <JoinWorkspaceModal
                open={joinWorkspaceOpen}
                onClose={() => setJoinWorkspaceOpen(false)}
              />
            </section>
          )}

          {/* Hero Welcome Banner */}
          <div className="relative overflow-hidden rounded-2xl border border-border/80 bg-gradient-to-r from-bg-raised via-bg-panel to-bg-raised p-5 md:p-7 shadow-lg">
            <div className="absolute -right-12 -top-12 h-56 w-56 rounded-full bg-brand/10 blur-3xl pointer-events-none" />
            <div className="absolute -left-12 -bottom-12 h-56 w-56 rounded-full bg-purple-500/10 blur-3xl pointer-events-none" />

            <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() =>
                    currentUser?.id &&
                    useUserProfileStore.getState().openFullProfile(currentUser.id)
                  }
                  className="group relative transition-transform hover:scale-105"
                  aria-label={t("home.openProfile", { name: userName })}
                >
                  <Avatar
                    name={userName}
                    avatarUrl={currentUser?.avatarUrl}
                    size={52}
                    status={userPresence}
                  />
                </button>
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-xl md:text-2xl font-bold tracking-tight text-content">
                      {t(getGreetingKey(), { name: userName })}
                    </h1>
                    {userHandle && (
                      <span className="hidden sm:inline-block rounded-full bg-brand/10 px-2.5 py-0.5 text-xs font-semibold text-brand border border-brand/20">
                        {userHandle}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs md:text-sm text-content-muted">{t("home.subtitle")}</p>
                </div>
              </div>

              {/* Quick Actions Cluster */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  size="sm"
                  onClick={() => {
                    useUiStore.getState().selectDm(null);
                    useUiStore.getState().setDmSearchOpen(true);
                  }}
                  className="bg-brand text-brand-fg hover:bg-brand-hover shadow-md hover:shadow-brand/25 transition-all duration-200"
                >
                  <Icon name="plus" size={15} />
                  <span>{t("home.newMessage")}</span>
                </Button>

                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    useUiStore.getState().selectDm(null);
                    useUiStore.getState().setDmCreateGroupOpen(true);
                  }}
                  className="border border-border/60 hover:bg-bg-hover hover:border-border"
                >
                  <Icon name="team" size={15} />
                  <span>{t("dm.group.create.title")}</span>
                </Button>

                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => useNotificationStore.getState().setPanelOpen(true)}
                  className="relative border border-border/60 hover:bg-bg-hover hover:border-border"
                >
                  <Icon name="bell" size={15} />
                  <span className="hidden md:inline">{t("home.viewNotifications")}</span>
                  {summary.importantUnreadCount > 0 && (
                    <span className="ml-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-brand-fg">
                      {summary.importantUnreadCount}
                    </span>
                  )}
                </Button>

                {(unreadDms > 0 || summary.importantUnreadCount > 0) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void markAllRead()}
                    title={t("home.markAllRead")}
                    className="border border-border/60 text-content-muted hover:text-content hover:bg-bg-hover"
                  >
                    <Icon name="archive" size={15} />
                    <span className="hidden lg:inline">{t("home.markAllRead")}</span>
                  </Button>
                )}
              </div>
            </div>
          </div>

          {/* Metric Overview Grid */}
          <section
            aria-label={t("home.activity")}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
          >
            {/* Metric 1: Unread Messages */}
            <button
              type="button"
              onClick={() => setMsgFilter(msgFilter === "unread" ? "all" : "unread")}
              className={cn(
                "group relative overflow-hidden rounded-xl border p-4 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg",
                msgFilter === "unread"
                  ? "border-brand bg-brand/10 ring-1 ring-brand/40"
                  : "border-border/70 bg-bg-raised/90 hover:border-brand/40 hover:bg-bg-raised",
              )}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-content-muted group-hover:text-content transition-colors">
                  {t("home.unreadMessages")}
                </span>
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand/15 text-brand border border-brand/20 group-hover:scale-110 transition-transform">
                  <Icon name="message" size={18} />
                </div>
              </div>
              <div className="mt-3 flex items-baseline justify-between">
                <span className="text-2xl font-bold tracking-tight text-content">{unreadDms}</span>
                {unreadDms > 0 && (
                  <span className="inline-flex items-center rounded-full bg-brand/20 px-2 py-0.5 text-[10px] font-bold text-brand uppercase tracking-wider">
                    {t("home.filterUnread")}
                  </span>
                )}
              </div>
            </button>

            {/* Metric 2: Important Notifications */}
            <button
              type="button"
              onClick={() => useNotificationStore.getState().setPanelOpen(true)}
              className="group relative overflow-hidden rounded-xl border border-border/70 bg-bg-raised/90 p-4 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-purple-500/40 hover:bg-bg-raised hover:shadow-lg"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-content-muted group-hover:text-content transition-colors">
                  {t("home.important")}
                </span>
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-500/15 text-purple-400 border border-purple-500/20 group-hover:scale-110 transition-transform">
                  <Icon name="bell" size={18} />
                </div>
              </div>
              <div className="mt-3 flex items-baseline justify-between">
                <span className="text-2xl font-bold tracking-tight text-content">
                  {summary.importantUnreadCount}
                </span>
                {summary.importantUnreadCount > 0 && (
                  <span className="inline-flex items-center rounded-full bg-purple-500/20 px-2 py-0.5 text-[10px] font-bold text-purple-400 uppercase tracking-wider">
                    Action
                  </span>
                )}
              </div>
            </button>

            {/* Metric 3: Online Contacts */}
            <button
              type="button"
              onClick={() => setFilter("online")}
              className={cn(
                "group relative overflow-hidden rounded-xl border p-4 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg",
                filter === "online"
                  ? "border-emerald-500/60 bg-emerald-500/10 ring-1 ring-emerald-500/30"
                  : "border-border/70 bg-bg-raised/90 hover:border-emerald-500/40 hover:bg-bg-raised",
              )}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-content-muted group-hover:text-content transition-colors">
                  {t("home.onlineContacts")}
                </span>
                <div className="relative flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/20 group-hover:scale-110 transition-transform">
                  <Icon name="user" size={18} />
                  <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                </div>
              </div>
              <div className="mt-3 flex items-baseline justify-between">
                <span className="text-2xl font-bold tracking-tight text-content">
                  {onlineContactsCount}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Live
                </span>
              </div>
            </button>

            {/* Metric 4: Pending Requests & Action Items */}
            <button
              type="button"
              onClick={() => setFilter("pending")}
              className={cn(
                "group relative overflow-hidden rounded-xl border p-4 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg",
                filter === "pending"
                  ? "border-amber-500/60 bg-amber-500/10 ring-1 ring-amber-500/30"
                  : "border-border/70 bg-bg-raised/90 hover:border-amber-500/40 hover:bg-bg-raised",
              )}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-content-muted group-hover:text-content transition-colors">
                  {t("home.pendingRequests")}
                </span>
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400 border border-amber-500/20 group-hover:scale-110 transition-transform">
                  <Icon name="inbox" size={18} />
                </div>
              </div>
              <div className="mt-3 flex items-baseline justify-between">
                <span className="text-2xl font-bold tracking-tight text-content">
                  {incoming.length}
                </span>
                {metrics.failed > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-danger/20 px-2 py-0.5 text-[10px] font-semibold text-danger">
                    {metrics.failed} retry
                  </span>
                )}
              </div>
            </button>
          </section>

          {/* Unread Messages Spotlight Banner (Shown when there are unread DMs) */}
          {unreadConversations.length > 0 && (
            <div className="rounded-xl border border-brand/30 bg-gradient-to-r from-brand/10 via-bg-raised to-brand/5 p-4 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <span className="flex h-2 w-2 rounded-full bg-brand animate-ping" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-brand">
                    {t("home.unreadSpotlight")} ({unreadConversations.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setMsgFilter("unread")}
                  className="text-xs font-medium text-brand hover:underline"
                >
                  {t("home.openMessages")}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {unreadConversations.slice(0, 3).map((conv) => {
                  const title = dmConversationTitle(conv);
                  const status = visibleDmPresence(conv.peer?.presenceStatus ?? null);
                  return (
                    <button
                      type="button"
                      key={`spotlight:${conv.id}`}
                      {...newTabClickProps(() => openConversation(conv.id))}
                      className="flex items-center gap-3 rounded-lg border border-border/60 bg-bg-panel/90 p-2.5 text-left transition-all hover:border-brand/40 hover:bg-bg-hover hover:shadow-md"
                    >
                      <Avatar
                        name={title}
                        avatarUrl={conv.peer?.avatarUrl ?? conv.iconUrl}
                        size={36}
                        status={status ?? undefined}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-xs font-semibold text-content">
                            {title}
                          </span>
                          <span className="shrink-0 text-[10px] text-content-faint">
                            {formatRelativeTime(conv.lastMessage?.createdAt || conv.updatedAt)}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-content-muted">
                          {conv.lastMessage?.content || t("dm.noMessages")}
                        </p>
                      </div>
                      <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-brand-fg">
                        {conv.unreadCount > 99 ? "99+" : conv.unreadCount}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Main Grid: Messages & People */}
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(340px,0.85fr)]">
            {/* Left Column: Recent Messages */}
            <section className="flex flex-col min-w-0 rounded-xl border border-border/80 bg-bg-raised shadow-sm">
              {/* Header & Tabs */}
              <div className="border-b border-border/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-content flex items-center gap-2">
                      <Icon name="message" size={16} className="text-brand" />
                      <span>{t("home.recentMessages")}</span>
                    </h2>
                    <p className="text-[11px] text-content-muted">{t("home.recentMessagesHint")}</p>
                  </div>

                  <button
                    type="button"
                    className="text-xs font-semibold text-brand hover:text-brand-hover transition-colors"
                    onClick={() => useUiStore.getState().selectDm(null)}
                  >
                    {t("home.openMessages")} →
                  </button>
                </div>

                {/* Filter & Search Bar */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-bg-panel p-1 border border-border/50">
                    {(
                      [
                        ["all", t("home.filterAll")],
                        [
                          "unread",
                          `${t("home.filterUnread")}${unreadDms > 0 ? ` (${unreadDms})` : ""}`,
                        ],
                        [
                          "drafts",
                          `${t("home.filterDrafts")}${draftCount > 0 ? ` (${draftCount})` : ""}`,
                        ],
                        [
                          "requests",
                          `${t("home.filterRequests")}${requestCount > 0 ? ` (${requestCount})` : ""}`,
                        ],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        type="button"
                        key={value}
                        onClick={() => setMsgFilter(value)}
                        className={cn(
                          "shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium transition-all",
                          msgFilter === value
                            ? "bg-bg-raised text-content shadow-sm border border-border/60 font-semibold"
                            : "text-content-faint hover:text-content hover:bg-bg-hover/50",
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="relative shrink-0 sm:w-44">
                    <Icon
                      name="search"
                      size={13}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-content-faint"
                    />
                    <input
                      type="text"
                      value={searchMsgQuery}
                      onChange={(e) => setSearchMsgQuery(e.target.value)}
                      placeholder={t("home.searchMessagesPlaceholder")}
                      className="w-full rounded-md border border-border/60 bg-bg-panel pl-8 pr-6 py-1 text-[11px] text-content placeholder:text-content-faint focus:border-brand focus:outline-none"
                    />
                    {searchMsgQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchMsgQuery("")}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-content-faint hover:text-content"
                      >
                        <Icon name="close" size={12} />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Conversations List */}
              <div className="min-h-0 flex-1">
                {filteredConversations.length > 0 ? (
                  <div className="divide-y divide-border-subtle/60">
                    {filteredConversations.map((conversation) => {
                      const title = dmConversationTitle(conversation);
                      const status = visibleDmPresence(conversation.peer?.presenceStatus ?? null);
                      const timeStr = formatRelativeTime(
                        conversation.lastMessage?.createdAt || conversation.updatedAt,
                      );
                      return (
                        <button
                          type="button"
                          key={conversation.id}
                          {...newTabClickProps(() => openConversation(conversation.id))}
                          className={cn(
                            "group flex w-full items-center gap-3.5 px-4 py-3 text-left outline-none transition-all hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/60",
                            conversation.unreadCount > 0 && "bg-brand/5",
                          )}
                        >
                          <Avatar
                            name={title}
                            avatarUrl={conversation.peer?.avatarUrl ?? conversation.iconUrl}
                            size={40}
                            status={status ?? undefined}
                            className="shrink-0 transition-transform group-hover:scale-105"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={cn(
                                    "truncate text-sm font-semibold",
                                    conversation.unreadCount > 0
                                      ? "text-content"
                                      : "text-content/90",
                                  )}
                                >
                                  {title}
                                </span>
                                {conversation.isRequest && (
                                  <span className="shrink-0 rounded bg-warning/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-warning border border-warning/20">
                                    {t("home.request")}
                                  </span>
                                )}
                              </div>
                              <span className="shrink-0 text-[11px] font-medium text-content-faint">
                                {timeStr}
                              </span>
                            </div>
                            <p
                              className={cn(
                                "mt-1 truncate text-xs",
                                conversation.draftPreview
                                  ? "italic font-medium text-brand"
                                  : conversation.unreadCount > 0
                                    ? "font-medium text-content"
                                    : "text-content-muted",
                              )}
                            >
                              {conversation.draftPreview
                                ? t("dm.draftPreview", {
                                    preview: conversation.draftPreview,
                                  })
                                : conversation.lastMessage?.content || t("dm.noMessages")}
                            </p>
                          </div>
                          {conversation.unreadCount > 0 && (
                            <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-brand px-1.5 text-[10px] font-bold text-brand-fg shadow-sm">
                              {conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-bg-panel border border-border text-content-faint mb-3">
                      <Icon name="message" size={22} />
                    </div>
                    <p className="text-sm font-medium text-content-muted">
                      {t("home.noRecentMessages")}
                    </p>
                  </div>
                )}
              </div>
            </section>

            {/* Right Column: People & Contacts Hub */}
            <section className="flex flex-col min-w-0 rounded-xl border border-border/80 bg-bg-raised shadow-sm">
              {/* Header & Filter Tabs */}
              <div className="border-b border-border/70 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-content flex items-center gap-2">
                    <Icon name="user" size={16} className="text-emerald-400" />
                    <span>{t("home.people")}</span>
                  </h2>
                </div>

                {/* Filter Tabs */}
                <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-bg-panel p-1 border border-border/50">
                  {(
                    [
                      ["online", `${t("home.filters.online")} (${onlineContactsCount})`],
                      ["all", `${t("home.filters.all")} (${contacts.length})`],
                      [
                        "pending",
                        `${t("home.filters.pending")} (${incoming.length + outgoing.length})`,
                      ],
                      ["blocked", `${t("home.filters.blocked")} (${blocked.length})`],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      type="button"
                      key={value}
                      onClick={() => setFilter(value)}
                      className={cn(
                        "shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium transition-all",
                        filter === value
                          ? "bg-bg-raised text-content shadow-sm border border-border/60 font-semibold"
                          : "text-content-faint hover:text-content hover:bg-bg-hover/50",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Search Input */}
                <div className="relative">
                  <Icon
                    name="search"
                    size={13}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-content-faint"
                  />
                  <input
                    type="text"
                    value={searchPeopleQuery}
                    onChange={(e) => setSearchPeopleQuery(e.target.value)}
                    placeholder={t("home.searchContactsPlaceholder")}
                    className="w-full rounded-md border border-border/60 bg-bg-panel pl-8 pr-6 py-1.5 text-[11px] text-content placeholder:text-content-faint focus:border-brand focus:outline-none"
                  />
                  {searchPeopleQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchPeopleQuery("")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-content-faint hover:text-content"
                    >
                      <Icon name="close" size={12} />
                    </button>
                  )}
                </div>
              </div>

              {/* People List */}
              <div className="min-h-0 flex-1">
                {loadingPeople ? (
                  <p className="px-5 py-12 text-center text-xs font-medium text-content-faint">
                    {t("common.loading")}
                  </p>
                ) : people.length > 0 ? (
                  <div className="divide-y divide-border-subtle/60">
                    {people.map(({ user, contact }) => {
                      const status = visibleDmPresence(user.presenceStatus);
                      const pendingIncoming = contact?.direction === "incoming";
                      const pendingOutgoing = contact?.direction === "outgoing";
                      return (
                        <div
                          key={`${filter}:${user.id}`}
                          className="flex items-center gap-3 px-4 py-3 hover:bg-bg-hover/60 transition-colors"
                        >
                          <button
                            type="button"
                            aria-label={t("home.openProfile", { name: displayName(user) })}
                            onClick={() => useUserProfileStore.getState().openFullProfile(user.id)}
                            className="group relative transition-transform hover:scale-105 shrink-0"
                          >
                            <Avatar
                              name={displayName(user)}
                              avatarUrl={user.avatarUrl}
                              size={36}
                              status={status ?? undefined}
                            />
                          </button>
                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() =>
                                useUserProfileStore.getState().openFullProfile(user.id)
                              }
                              className="block truncate text-left text-xs font-semibold text-content hover:underline"
                            >
                              {displayName(user)}
                            </button>
                            <p className="truncate text-[11px] text-content-faint">
                              {pendingIncoming
                                ? t("home.incomingRequest")
                                : pendingOutgoing
                                  ? t("home.requestSent")
                                  : status
                                    ? t(`presence.${status}`)
                                    : t("home.statusHidden")}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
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
                                  className="h-7 px-2.5 text-xs bg-brand text-brand-fg"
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
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => void resolveOrCreateDirect(user.id)}
                                className="h-7 px-2.5 text-xs hover:bg-brand/10 hover:text-brand"
                              >
                                <Icon name="message" size={13} className="mr-1" />
                                {t("dm.userSearch.message")}
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-bg-panel border border-border text-content-faint mb-2">
                      <Icon name="user" size={18} />
                    </div>
                    <p className="text-xs font-medium text-content-muted">
                      {t(`home.empty.${filter}`)}
                    </p>
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Activity Feed Section */}
          {notifications.length > 0 && (
            <section className="rounded-xl border border-border/80 bg-bg-raised p-4 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-content-muted flex items-center gap-2">
                  <Icon name="activity" size={14} className="text-brand" />
                  <span>{t("home.activityStream")}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => useNotificationStore.getState().setPanelOpen(true)}
                  className="text-xs font-semibold text-brand hover:underline"
                >
                  {t("home.openMessages")}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                {notifications.slice(0, 4).map((item) => (
                  <button
                    type="button"
                    key={`feed:${item.id}`}
                    onClick={() => void openNotification(item)}
                    className={cn(
                      "flex flex-col gap-1.5 rounded-lg border border-border/60 bg-bg-panel/80 p-3 text-left transition-all hover:border-brand/40 hover:bg-bg-hover hover:shadow-sm",
                      !item.readAt && "border-l-2 border-l-brand bg-brand/5",
                    )}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-xs font-semibold capitalize text-content">
                        {item.type.replace(/_/g, " ")}
                      </span>
                      <span className="shrink-0 text-[10px] text-content-faint">
                        {formatRelativeTime(item.createdAt)}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-[11px] text-content-muted">
                      {item.preview ?? item.type}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
