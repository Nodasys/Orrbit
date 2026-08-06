import { type GlobalUserSearchResultDTO, SOCKET_EVENTS } from "@orrbit/shared";
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ApiError, api } from "../../lib/api.js";
import { copyToClipboard } from "../../lib/clipboard.js";
import { socketManager } from "../../lib/socket.js";
import { useDmStore } from "../../store/dm.js";
import { useUiStore } from "../../store/ui.js";
import { useUserProfileStore } from "../../store/userProfile.js";
import { Avatar } from "../ui/Avatar.js";
import { Button } from "../ui/Button.js";
import { Icon } from "../ui/Icons.js";
import { Spinner } from "../ui/Spinner.js";

type SearchState = "idle" | "typing" | "loading" | "results" | "empty" | "error";

function UserSearchMoreMenu({
  open,
  onClose,
  anchorRef,
  items,
}: {
  open: boolean;
  onClose: () => void;
  anchorRef: RefObject<HTMLElement | null>;
  items: Array<{ id: string; label: string; danger?: boolean; onClick: () => void }>;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });

  useLayoutEffect(() => {
    if (!open || !anchorRef.current || !menuRef.current) return;
    const anchor = anchorRef.current.getBoundingClientRect();
    const menu = menuRef.current.getBoundingClientRect();
    const margin = 8;
    const left = Math.min(
      Math.max(margin, anchor.right - menu.width),
      window.innerWidth - menu.width - margin,
    );
    const below = anchor.bottom + 4;
    const above = anchor.top - menu.height - 4;
    const top =
      below + menu.height + margin <= window.innerHeight ? below : Math.max(margin, above);
    setPos({ top, left });
  }, [open, anchorRef]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      if (anchorRef.current?.contains(event.target as Node)) return;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("scroll", onClose, true);
    return () => {
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("scroll", onClose, true);
    };
  }, [open, onClose, anchorRef]);

  if (!open) return null;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      className="fixed z-[120] w-40 rounded-md border border-border bg-bg-panel p-1 shadow-lg"
      style={{ top: pos.top, left: pos.left }}
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          className={`block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-bg-hover ${
            item.danger ? "text-danger" : "text-content"
          }`}
          onClick={() => {
            onClose();
            item.onClick();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>,
    document.body,
  );
}

function UserSearchResultActions({
  user,
  actingOn,
  onAct,
  onMessage,
  onProfile,
}: {
  user: GlobalUserSearchResultDTO;
  actingOn: string | null;
  onAct: (userId: string, action: () => Promise<unknown>) => Promise<void>;
  onMessage: (userId: string) => void;
  onProfile: (userId: string) => void;
}) {
  const { t } = useTranslation();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  const requestFor = async (direction: "incoming" | "outgoing") => {
    const contacts = await api.listDmContacts();
    const request = contacts[direction].find((contact) => contact.userId === user.id);
    if (!request) throw new Error(t("dm.userSearch.requestChanged"));
    return request.id;
  };

  return (
    <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
      {user.relationship === "incoming_request" ? (
        <>
          <Button
            size="sm"
            loading={actingOn === user.id}
            onClick={() =>
              void onAct(user.id, async () => api.acceptDmContact(await requestFor("incoming")))
            }
          >
            {t("dm.userSearch.accept")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              void onAct(user.id, async () => api.declineDmContact(await requestFor("incoming")))
            }
          >
            {t("dm.userSearch.decline")}
          </Button>
        </>
      ) : user.relationship === "outgoing_request" ? (
        <Button
          size="sm"
          variant="ghost"
          loading={actingOn === user.id}
          onClick={() =>
            void onAct(user.id, async () => api.cancelDmContact(await requestFor("outgoing")))
          }
        >
          {t("dm.userSearch.cancelRequest")}
        </Button>
      ) : user.relationship === "blocked_by_me" ? (
        <Button
          size="sm"
          variant="ghost"
          loading={actingOn === user.id}
          onClick={() => void onAct(user.id, () => api.unblockDmUser(user.id))}
        >
          {t("dm.userSearch.unblock")}
        </Button>
      ) : user.relationship === "contact" ||
        user.canOpenConversation ||
        user.canSendMessageRequest ? (
        <Button size="sm" onClick={() => onMessage(user.id)} loading={actingOn === user.id}>
          {t("dm.userSearch.message")}
        </Button>
      ) : user.canSendContactRequest ? (
        <Button
          size="sm"
          loading={actingOn === user.id}
          onClick={() => void onAct(user.id, () => api.sendDmContactRequest(user.id))}
        >
          {t("dm.userSearch.addContact")}
        </Button>
      ) : (
        <span className="px-2 text-xs text-content-faint">{t("dm.userSearch.unavailable")}</span>
      )}
      {user.relationship !== "blocked_by_me" && (
        <>
          <div ref={moreRef} className="inline-flex">
            <Button
              size="sm"
              variant="ghost"
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((open) => !open)}
            >
              {t("profile.more")}
            </Button>
          </div>
          <UserSearchMoreMenu
            open={moreOpen}
            onClose={() => setMoreOpen(false)}
            anchorRef={moreRef}
            items={[
              {
                id: "view",
                label: t("profile.viewFull"),
                onClick: () => onProfile(user.id),
              },
              {
                id: "copy",
                label: t("profile.copyUsername"),
                onClick: () => void copyToClipboard(`@${user.username}`),
              },
              {
                id: "block",
                label: t("profile.block"),
                danger: true,
                onClick: () => void onAct(user.id, () => api.blockDmUser(user.id)),
              },
              {
                id: "report",
                label: t("profile.report"),
                danger: true,
                onClick: () => void onAct(user.id, () => api.reportDmUser(user.id)),
              },
            ]}
          />
        </>
      )}
    </div>
  );
}

export function GlobalUserSearchModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<GlobalUserSearchResultDTO[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [state, setState] = useState<SearchState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [actingOn, setActingOn] = useState<string | null>(null);
  const requestId = useRef(0);
  const abort = useRef<AbortController | null>(null);

  const search = useCallback(
    async (cursor?: string, append = false) => {
      const q = query.trim();
      if (q.length < 3) {
        setUsers([]);
        setNextCursor(null);
        setState("idle");
        return;
      }
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      const currentRequest = ++requestId.current;
      setState("loading");
      setError(null);
      try {
        const page = await api.searchOrrbitUsers({ q, cursor, limit: 20 }, controller.signal);
        if (currentRequest !== requestId.current) return;
        setUsers((current) => (append ? [...current, ...page.users] : page.users));
        setNextCursor(page.nextCursor);
        setState(page.users.length === 0 && !append ? "empty" : "results");
      } catch (cause) {
        if (controller.signal.aborted || currentRequest !== requestId.current) return;
        const code = cause instanceof ApiError ? cause.code : "SEARCH_UNAVAILABLE";
        setError(
          t(`dm.userSearch.errors.${code}`, {
            defaultValue: cause instanceof Error ? cause.message : t("dm.userSearch.unavailable"),
          }),
        );
        setState("error");
      }
    },
    [query, t],
  );

  useEffect(() => {
    const q = query.trim();
    if (q.length < 3) {
      abort.current?.abort();
      setUsers([]);
      setNextCursor(null);
      setState(q.length === 0 ? "idle" : "typing");
      return;
    }
    setState("typing");
    const timer = window.setTimeout(() => void search(), 300);
    return () => window.clearTimeout(timer);
  }, [query, search]);

  useEffect(() => {
    const detach = socketManager.bindSocket("global-user-search", (socket) => {
      const refresh = () => void search();
      socket.on(SOCKET_EVENTS.DM_RELATIONSHIP_UPDATED, refresh);
      socket.on(SOCKET_EVENTS.DM_CONTACT_UPDATED, refresh);
      socket.on(SOCKET_EVENTS.DM_BLOCK_UPDATED, refresh);
      return () => {
        socket.off(SOCKET_EVENTS.DM_RELATIONSHIP_UPDATED, refresh);
        socket.off(SOCKET_EVENTS.DM_CONTACT_UPDATED, refresh);
        socket.off(SOCKET_EVENTS.DM_BLOCK_UPDATED, refresh);
      };
    });
    const reconnect = socketManager.onTransportConnected(() => {
      if (query.trim().length >= 3) void search();
    });
    return () => {
      detach();
      reconnect();
      abort.current?.abort();
    };
  }, [query, search]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const act = async (userId: string, action: () => Promise<unknown>, closeAfter = false) => {
    setActingOn(userId);
    setError(null);
    try {
      await action();
      if (closeAfter) onClose();
      else await search();
    } catch (cause) {
      const code = cause instanceof ApiError ? cause.code : "ACTION_FAILED";
      setError(
        t(`dm.userSearch.errors.${code}`, {
          defaultValue: t("dm.userSearch.actionFailed"),
        }),
      );
    } finally {
      setActingOn(null);
    }
  };

  const openMessage = (userId: string) =>
    act(
      userId,
      async () => {
        await useDmStore.getState().resolveOrCreateDirect(userId);
      },
      true,
    );

  const openProfile = (userId: string) => {
    onClose();
    useUserProfileStore.getState().openFullProfile(userId);
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center bg-overlay/60 p-3 pt-[8vh] backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="global-user-search-title"
        className="flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-border bg-bg-panel shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <h2 id="global-user-search-title" className="text-sm font-semibold text-content">
              {t("dm.userSearch.title")}
            </h2>
            <p className="text-xs text-content-faint">{t("dm.userSearch.description")}</p>
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                onClose();
                useUiStore.getState().setDmCreateGroupOpen(true);
              }}
            >
              {t("dm.group.create.title")}
            </Button>
            <Button variant="ghost" size="sm" onClick={onClose}>
              {t("common.close")}
            </Button>
          </div>
        </header>

        <form
          className="border-b border-border p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void search();
          }}
        >
          <label className="relative block">
            <span className="sr-only">{t("dm.userSearch.label")}</span>
            <Icon
              name="search"
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-content-faint"
            />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("dm.userSearch.placeholder")}
              aria-describedby="global-user-search-status"
              className="h-10 w-full rounded-md border border-border bg-bg pl-9 pr-3 text-sm text-content outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
              maxLength={100}
            />
          </label>
        </form>

        <p id="global-user-search-status" className="sr-only" aria-live="polite">
          {state === "loading"
            ? t("common.loading")
            : state === "results"
              ? t("dm.userSearch.resultCount", { count: users.length })
              : state === "empty"
                ? t("dm.userSearch.noResults")
                : ""}
        </p>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {(state === "loading" || state === "typing") && users.length === 0 ? (
            <div className="flex justify-center py-10">
              {state === "loading" ? <Spinner className="h-5 w-5" /> : null}
            </div>
          ) : state === "idle" ? (
            <p className="px-4 py-10 text-center text-sm text-content-faint">
              {t("dm.userSearch.idle")}
            </p>
          ) : state === "empty" ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm text-content-muted">{t("dm.userSearch.noResults")}</p>
              <p className="mt-1 text-xs text-content-faint">{t("dm.userSearch.privacyHint")}</p>
            </div>
          ) : (
            <ul className="space-y-1">
              {users.map((user) => (
                <li
                  key={user.id}
                  className="flex min-w-0 flex-wrap items-center gap-3 rounded-lg border border-border-subtle bg-bg px-3 py-2.5"
                >
                  <Avatar name={user.displayName} avatarUrl={user.avatarUrl} size={36} />
                  <button
                    type="button"
                    className="min-w-[9rem] flex-1 text-left"
                    onClick={() => openProfile(user.id)}
                  >
                    <span className="block truncate text-sm font-medium text-content">
                      {user.displayName}
                    </span>
                    <span className="block truncate text-xs text-content-faint">
                      @{user.username}
                      {user.mutualWorkspaceCount > 0
                        ? ` · ${t("dm.userSearch.mutualWorkspaces", {
                            count: user.mutualWorkspaceCount,
                          })}`
                        : ""}
                    </span>
                    <span className="mt-0.5 block text-[10px] text-content-muted">
                      {t(`dm.userSearch.relationship.${user.relationship}`)}
                    </span>
                  </button>
                  <UserSearchResultActions
                    user={user}
                    actingOn={actingOn}
                    onAct={act}
                    onMessage={(userId) => void openMessage(userId)}
                    onProfile={openProfile}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>

        {(error || nextCursor) && (
          <footer className="flex items-center justify-between gap-3 border-t border-border px-3 py-2">
            <p className="text-xs text-danger" role="alert">
              {error}
            </p>
            {nextCursor && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void search(nextCursor, true)}
                loading={state === "loading"}
              >
                {t("common.loadMore")}
              </Button>
            )}
          </footer>
        )}
      </section>
    </div>
  );
}
