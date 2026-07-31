import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ContactDTO, DmUserSummaryDTO } from "@orrbit/shared";
import { api } from "../lib/api.js";
import { outbox } from "../lib/outbox.js";
import { dmConversationTitle, useDmStore } from "../store/dm.js";
import { useNotificationStore } from "../store/notifications.js";
import { useToastStore } from "../store/toast.js";
import { useUiStore } from "../store/ui.js";
import { useUserProfileStore } from "../store/userProfile.js";
import { cn } from "../lib/cn.js";
import { visibleDmPresence } from "../lib/dm-presence.js";
import { Avatar } from "../components/ui/Avatar.js";
import { Button } from "../components/ui/Button.js";
import { Icon } from "../components/ui/Icons.js";
import { GlobalSearchBar } from "../components/search/GlobalSearchBar.js";
import { NotificationBell } from "../components/notifications/NotificationCenter.js";

type PeopleFilter = "online" | "all" | "pending" | "blocked";

function displayName(user: DmUserSummaryDTO): string {
  return user.nickname || user.displayName || user.username;
}

export function HomeView() {
  const { t } = useTranslation();
  const conversations = useDmStore((state) => state.conversations);
  const loadConversations = useDmStore((state) => state.loadConversations);
  const openConversation = useDmStore((state) => state.openConversation);
  const resolveOrCreateDirect = useDmStore((state) => state.resolveOrCreateDirect);
  const summary = useNotificationStore((state) => state.summary);
  const pushToast = useToastStore((state) => state.push);
  const [filter, setFilter] = useState<PeopleFilter>("online");
  const [contacts, setContacts] = useState<ContactDTO[]>([]);
  const [incoming, setIncoming] = useState<ContactDTO[]>([]);
  const [outgoing, setOutgoing] = useState<ContactDTO[]>([]);
  const [blocked, setBlocked] = useState<DmUserSummaryDTO[]>([]);
  const [loadingPeople, setLoadingPeople] = useState(true);
  const [actionId, setActionId] = useState<string | null>(null);
  const [metrics, setMetrics] = useState(() => outbox.getMetrics());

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

  const people = useMemo(() => {
    if (filter === "blocked") return blocked.map((user) => ({ user, contact: null }));
    if (filter === "pending") {
      return [...incoming, ...outgoing].map((contact) => ({
        user: contact.user,
        contact,
      }));
    }
    return contacts
      .filter(
        (contact) =>
          filter === "all" || visibleDmPresence(contact.user.presenceStatus) === "online",
      )
      .map((contact) => ({ user: contact.user, contact }));
  }, [blocked, contacts, filter, incoming, outgoing]);

  const act = async (id: string, action: () => Promise<unknown>) => {
    setActionId(id);
    try {
      await action();
      await refreshPeople();
    } finally {
      setActionId(null);
    }
  };

  const recent = conversations.filter((conversation) => !conversation.archivedAt).slice(0, 8);
  const unreadDms = conversations.reduce(
    (count, conversation) => count + conversation.unreadCount,
    0,
  );

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg-panel">
      <header className="app-no-drag flex shrink-0 items-center gap-3 border-b border-border bg-bg-panel px-3 py-2">
        <div className="min-w-0 flex-1">
          <GlobalSearchBar />
        </div>
        <NotificationBell />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-5 lg:p-7">
        <div className="mx-auto max-w-6xl">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-brand">
                Orrbit
              </p>
              <h1 className="mt-1 text-2xl font-semibold text-content">{t("home.title")}</h1>
              <p className="mt-1 text-sm text-content-muted">{t("home.subtitle")}</p>
            </div>
            <Button
              size="sm"
              onClick={() => {
                useUiStore.getState().selectDm(null);
                useUiStore.getState().setDmSearchOpen(true);
              }}
            >
              <Icon name="plus" size={14} />
              {t("home.newMessage")}
            </Button>
          </div>

          <section
            aria-label={t("home.activity")}
            className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4"
          >
            {[
              [t("home.unreadMessages"), unreadDms],
              [t("home.important"), summary.importantUnreadCount],
              [t("home.pendingRequests"), incoming.length],
              [t("home.failedOutbox"), metrics.failed],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-lg border border-border bg-bg-raised p-4">
                <p className="text-2xl font-semibold text-content">{value}</p>
                <p className="mt-1 text-xs text-content-muted">{label}</p>
              </div>
            ))}
          </section>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(320px,.85fr)]">
            <section className="min-w-0 rounded-lg border border-border bg-bg">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <div>
                  <h2 className="text-sm font-semibold text-content">{t("home.recentMessages")}</h2>
                  <p className="text-[11px] text-content-faint">{t("home.recentMessagesHint")}</p>
                </div>
                <button
                  type="button"
                  className="text-xs font-medium text-brand hover:text-brand-hover"
                  onClick={() => useUiStore.getState().selectDm(null)}
                >
                  {t("home.openMessages")}
                </button>
              </div>
              {recent.length ? (
                <div className="divide-y divide-border-subtle">
                  {recent.map((conversation) => {
                    const title = dmConversationTitle(conversation);
                    const status = visibleDmPresence(conversation.peer?.presenceStatus ?? null);
                    return (
                      <button
                        type="button"
                        key={conversation.id}
                        onClick={() => void openConversation(conversation.id)}
                        className="flex w-full items-center gap-3 px-4 py-3 text-left outline-none hover:bg-bg-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/60"
                      >
                        <Avatar
                          name={title}
                          avatarUrl={conversation.peer?.avatarUrl ?? conversation.iconUrl}
                          size={36}
                          status={status ?? undefined}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium text-content">
                              {title}
                            </span>
                            {conversation.isRequest && (
                              <span className="rounded bg-warning/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-warning">
                                {t("home.request")}
                              </span>
                            )}
                          </div>
                          <p
                            className={cn(
                              "mt-0.5 truncate text-xs",
                              conversation.draftPreview
                                ? "italic text-brand"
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
                          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-brand-fg">
                            {conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="px-5 py-10 text-center text-sm text-content-faint">
                  {t("home.noRecentMessages")}
                </p>
              )}
            </section>

            <section className="min-w-0 rounded-lg border border-border bg-bg">
              <div className="border-b border-border px-4 pt-3">
                <h2 className="text-sm font-semibold text-content">{t("home.people")}</h2>
                <div className="mt-3 flex gap-4 overflow-x-auto">
                  {(["online", "all", "pending", "blocked"] as const).map((value) => (
                    <button
                      type="button"
                      key={value}
                      onClick={() => setFilter(value)}
                      className={cn(
                        "shrink-0 border-b-2 pb-2 text-xs font-medium",
                        filter === value
                          ? "border-brand text-content"
                          : "border-transparent text-content-faint hover:text-content",
                      )}
                    >
                      {t(`home.filters.${value}`)}
                    </button>
                  ))}
                </div>
              </div>
              {loadingPeople ? (
                <p className="px-5 py-10 text-center text-sm text-content-faint">
                  {t("common.loading")}
                </p>
              ) : people.length ? (
                <div className="divide-y divide-border-subtle">
                  {people.map(({ user, contact }) => {
                    const status = visibleDmPresence(user.presenceStatus);
                    const pendingIncoming = contact?.direction === "incoming";
                    const pendingOutgoing = contact?.direction === "outgoing";
                    return (
                      <div
                        key={`${filter}:${user.id}`}
                        className="flex items-center gap-3 px-4 py-3"
                      >
                        <button
                          type="button"
                          aria-label={t("home.openProfile", { name: displayName(user) })}
                          onClick={() => useUserProfileStore.getState().openFullProfile(user.id)}
                        >
                          <Avatar
                            name={displayName(user)}
                            avatarUrl={user.avatarUrl}
                            size={34}
                            status={status ?? undefined}
                          />
                        </button>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-content">
                            {displayName(user)}
                          </p>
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
                        <div className="flex shrink-0 items-center gap-1">
                          {filter === "blocked" ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              loading={actionId === user.id}
                              onClick={() => void act(user.id, () => api.unblockDmUser(user.id))}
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
                            >
                              {t("dm.userSearch.cancelRequest")}
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => void resolveOrCreateDirect(user.id)}
                            >
                              {t("dm.userSearch.message")}
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="px-5 py-10 text-center text-sm text-content-faint">
                  {t(`home.empty.${filter}`)}
                </p>
              )}
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}
