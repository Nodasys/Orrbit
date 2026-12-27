import { INSTANCE_PERMISSIONS } from "@orrbit/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { pushDismissHandler } from "../commands/dismiss.js";
import {
  ConfirmDialog,
  SettingsPageTitleContext,
} from "../components/settings/SettingsControls.js";
import { renderSettingsSection } from "../components/settings/SettingsSectionContent.js";
import { Avatar } from "../components/ui/Avatar.js";
import { Icon, type IconName } from "../components/ui/Icons.js";
import { api } from "../lib/api.js";
import { cn } from "../lib/cn.js";
import {
  filterSettingsNav,
  findSettingsNavItem,
  isNavItemInteractive,
  resolveSettingsSectionId,
  SETTINGS_CATEGORIES,
  type SettingsNavItem,
} from "../settings/navigation.js";
import { useAuthStore } from "../store/auth.js";
import { useSelfPresence } from "../store/presence.js";
import { useSettingsStore } from "../store/settings.js";
import { useUiStore } from "../store/ui.js";

const SECTION_ICONS: Record<string, IconName> = {
  "account.myAccount": "user",
  "account.profile": "smile",
  "account.security": "shield",
  "account.privacy": "eyeOff",
  "account.connections": "link",
  "application.appearance": "palette",
  "application.accessibility": "accessibility",
  "application.language": "globe",
  "application.notifications": "bell",
  "application.windows": "monitor",
  "application.sounds": "volume",
  "application.voiceVideo": "video",
  "application.textMedia": "image",
  "application.performance": "gauge",
  "application.advanced": "code",
  "workspace.workspaces": "folder",
  "workspace.integrations": "puzzle",
  "data.storage": "database",
  "data.backups": "archive",
  "data.activity": "history",
  "data.localSearch": "search",
  "data.crashReports": "activity",
  "data.export": "download",
  "management.members": "team",
  "management.updates": "refresh",
  "management.feedback": "inbox",
  "management.desktopHealth": "gauge",
  "management.diagnostics": "activity",
  "management.about": "info",
  "help.center": "help",
  "help.shortcuts": "keyboard",
  "help.report": "flag",
  "help.featureRequests": "lightbulb",
  "help.status": "server",
  "legal.privacy": "lock",
  "legal.terms": "file",
  "legal.licenses": "code",
  "legal.notices": "file",
  "legal.information": "scale",
};

export function SettingsPage() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const closeSettings = useUiStore((s) => s.closeSettings);
  const settingsSection = useUiStore((s) => s.settingsSection);
  const setSettingsSection = useUiStore((s) => s.setSettingsSection);
  const settingsMobilePane = useUiStore((s) => s.settingsMobilePane);
  const setSettingsMobilePane = useUiStore((s) => s.setSettingsMobilePane);
  const hydrateMachine = useSettingsStore((s) => s.hydrateMachine);
  const hydrateAccount = useSettingsStore((s) => s.hydrateAccount);
  const error = useSettingsStore((s) => s.error);
  const { effectiveStatus } = useSelfPresence();

  const [query, setQuery] = useState("");
  const [updatesAllowed, setUpdatesAllowed] = useState(false);
  const [operatorAllowed, setOperatorAllowed] = useState(false);
  const [instanceAdminAllowed, setInstanceAdminAllowed] = useState(false);
  const [feedbackInboxAllowed, setFeedbackInboxAllowed] = useState(false);
  const [desktopHealthAllowed, setDesktopHealthAllowed] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [eraseLocalData, setEraseLocalData] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const contentRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const resolvedSection = resolveSettingsSectionId(settingsSection);

  const filteredNav = useMemo(() => {
    const items = filterSettingsNav(query, (key) => t(key));
    return items.filter((item) => {
      if (item.id === "management.updates") return updatesAllowed;
      if (item.id === "data.backups") return operatorAllowed;
      if (item.id === "management.members") return instanceAdminAllowed;
      if (item.id === "management.feedback") return feedbackInboxAllowed;
      if (item.id === "management.desktopHealth") return desktopHealthAllowed;
      return true;
    });
  }, [
    query,
    t,
    updatesAllowed,
    operatorAllowed,
    instanceAdminAllowed,
    feedbackInboxAllowed,
    desktopHealthAllowed,
  ]);
  const activeItem = findSettingsNavItem(resolvedSection);
  const labelOf = (item: SettingsNavItem) =>
    t(item.labelKey, { defaultValue: item.id.split(".").pop() ?? item.id });
  const pageTitle = activeItem ? labelOf(activeItem) : settingsSection;
  const activeCategory = SETTINGS_CATEGORIES.find((c) => c.id === activeItem?.category);

  useEffect(() => {
    void api
      .getUpdateAccess()
      .then((access) => setUpdatesAllowed(access.allowed && access.serviceAvailable))
      .catch(() => setUpdatesAllowed(false));
    void api
      .getOperationsAccess()
      .then(({ allowed }) => setOperatorAllowed(allowed))
      .catch(() => setOperatorAllowed(false));
    void api
      .getInstancePermissions()
      .then(({ permissions }) =>
        setInstanceAdminAllowed(
          permissions.permissions.includes(INSTANCE_PERMISSIONS.VIEW_USERS) ||
            permissions.permissions.includes(INSTANCE_PERMISSIONS.VIEW_ROLES),
        ),
      )
      .catch(() => setInstanceAdminAllowed(false));
    void api
      .getFeedbackAccess()
      .then(({ canTriage }) => setFeedbackInboxAllowed(canTriage))
      .catch(() => setFeedbackInboxAllowed(false));
    void api
      .getDesktopHealthAccess()
      .then(({ canView }) => setDesktopHealthAllowed(canView))
      .catch(() => setDesktopHealthAllowed(false));
  }, []);

  useEffect(() => {
    const resolved = resolveSettingsSectionId(settingsSection);
    if (resolved !== settingsSection) setSettingsSection(resolved);
  }, [settingsSection, setSettingsSection]);

  useEffect(() => {
    void hydrateMachine();
    void hydrateAccount();
  }, [hydrateMachine, hydrateAccount]);

  useEffect(() => {
    return pushDismissHandler(() => {
      closeSettings();
      return true;
    });
  }, [closeSettings]);

  // While a search is typed, Escape clears it before it would close the settings page.
  const hasQuery = query.length > 0;
  useEffect(() => {
    if (!hasQuery) return undefined;
    return pushDismissHandler(() => {
      setQuery("");
      return true;
    });
  }, [hasQuery]);

  // A new page starts at its top rather than wherever the previous one was scrolled to.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll only when the page changes.
  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [resolvedSection]);

  const selectSection = (sectionId: string) => {
    setSettingsSection(sectionId);
    setSettingsMobilePane("content");
  };

  const showNav = settingsMobilePane === "nav";
  const showContent = settingsMobilePane === "content";
  const searching = query.trim().length > 0;

  const renderNavItem = (item: SettingsNavItem, withCategory = false) => {
    const interactive = isNavItemInteractive(item);
    const active = resolvedSection === item.id;
    const category = SETTINGS_CATEGORIES.find((c) => c.id === item.category);
    return (
      <li key={item.id}>
        <button
          type="button"
          onClick={() => selectSection(item.id)}
          aria-current={active ? "page" : undefined}
          className={cn(
            "group flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13.5px] transition-colors",
            "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
            active
              ? "bg-brand/[0.12] font-medium text-content"
              : "text-content-muted hover:bg-bg-hover hover:text-content",
            !interactive && "opacity-60",
          )}
        >
          <Icon
            name={SECTION_ICONS[item.id] ?? "settings"}
            size={15}
            className={cn(
              "shrink-0 transition-colors",
              active ? "text-brand" : "text-content-faint group-hover:text-content-muted",
            )}
          />
          <span className="min-w-0 flex-1 truncate">{labelOf(item)}</span>
          {withCategory && category && (
            <span className="shrink-0 text-[11px] text-content-faint">
              {t(category.labelKey, { defaultValue: category.id })}
            </span>
          )}
          {!interactive && (
            <span className="shrink-0 rounded-full bg-bg-hover px-1.5 text-[10px] font-medium leading-4 text-content-faint">
              {t("settings.comingLater")}
            </span>
          )}
        </button>
      </li>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1">
        <aside
          className={cn(
            "flex w-full shrink-0 flex-col border-r border-border-subtle bg-bg-raised md:w-[264px]",
            showContent && "hidden md:flex",
            showNav && "flex",
          )}
        >
          <div className="flex h-12 shrink-0 items-center gap-1 px-3">
            <button
              type="button"
              className="rounded-md p-1.5 text-content-muted hover:bg-bg-hover hover:text-content md:hidden"
              onClick={() => (showContent ? setSettingsMobilePane("nav") : closeSettings())}
              aria-label={showContent ? t("settings.backToNav") : t("settings.closeSettings")}
            >
              <Icon name="chevron" size={18} className={showNav ? "-scale-x-100" : ""} />
            </button>
            <h1 className="flex-1 px-1 text-[15px] font-semibold text-content">
              {t("settings.title", { defaultValue: "Settings" })}
            </h1>
          </div>

          {user && (
            <div className="px-3 pb-2">
              <button
                type="button"
                onClick={() => selectSection("account.myAccount")}
                className={cn(
                  "group flex w-full items-center gap-3 rounded-xl border p-2.5 text-left transition-colors",
                  resolvedSection === "account.myAccount"
                    ? "border-brand/30 bg-brand/[0.07]"
                    : "border-border-subtle bg-bg hover:border-border hover:bg-bg-hover/50",
                )}
              >
                <Avatar
                  name={user.displayName}
                  avatarUrl={user.avatarUrl}
                  size={38}
                  status={effectiveStatus}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-semibold text-content">
                    {user.displayName}
                  </span>
                  <span className="block truncate text-[12px] text-content-faint">
                    {user.username ? `@${user.username}` : t("settings.nav.myAccount")}
                  </span>
                </span>
                <Icon
                  name="chevron"
                  size={13}
                  className="shrink-0 text-content-faint transition-transform group-hover:translate-x-0.5"
                />
              </button>
            </div>
          )}

          <div className="px-3 pb-2 pt-1">
            <label className="flex h-8 items-center gap-2 rounded-lg border border-border-subtle bg-bg px-2.5 text-content-faint transition-colors focus-within:border-brand/50">
              <Icon name="search" size={14} />
              <input
                ref={searchRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && filteredNav[0]) {
                    selectSection(filteredNav[0].id);
                  }
                }}
                placeholder={t("settings.searchPlaceholder", { defaultValue: "Search settings" })}
                aria-label={t("settings.searchPlaceholder", { defaultValue: "Search settings" })}
                className="min-w-0 flex-1 bg-transparent text-[13px] text-content outline-none placeholder:text-content-faint"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    searchRef.current?.focus();
                  }}
                  aria-label={t("common.clear")}
                  className="rounded p-0.5 hover:text-content"
                >
                  <Icon name="close" size={12} />
                </button>
              )}
            </label>
          </div>

          <nav
            data-dense-list
            className="min-h-0 flex-1 overflow-y-auto px-3 pb-3"
            aria-label={t("settings.title", { defaultValue: "Settings" })}
          >
            {searching ? (
              filteredNav.length > 0 ? (
                <ul className="flex flex-col gap-px pt-1">
                  {filteredNav.map((item) => renderNavItem(item, true))}
                </ul>
              ) : (
                <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                  <Icon name="search" size={18} className="text-content-faint" />
                  <p className="text-[12.5px] text-content-faint">{t("settings.noResults")}</p>
                </div>
              )
            ) : (
              SETTINGS_CATEGORIES.map((category) => {
                const items = filteredNav.filter((item) => item.category === category.id);
                if (items.length === 0) return null;
                return (
                  <div key={category.id} className="mb-2">
                    <p className="px-2.5 pb-1 pt-3 text-[12px] font-semibold text-content-faint">
                      {t(category.labelKey, { defaultValue: category.id })}
                    </p>
                    <ul className="flex flex-col gap-px">
                      {items.map((item) => renderNavItem(item))}
                    </ul>
                  </div>
                );
              })
            )}
          </nav>
          <div className="border-t border-border-subtle p-3">
            <button
              type="button"
              onClick={() => {
                setEraseLocalData(false);
                setLogoutOpen(true);
              }}
              className="flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13.5px] font-medium text-danger transition-colors hover:bg-danger/10"
            >
              <Icon name="logout" size={15} />
              {t("settings.logout", { defaultValue: "Log out" })}
            </button>
          </div>
        </aside>

        <main
          ref={contentRef}
          className={cn(
            "relative min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto",
            showNav && "hidden md:block",
            showContent && "block",
          )}
        >
          <div className="sticky top-0 z-20 flex items-start justify-end px-5 pt-4 md:h-0 md:pt-0">
            <button
              type="button"
              onClick={() => void closeSettings()}
              aria-label={t("settings.closeSettings")}
              title={t("settings.closeSettings")}
              className="group hidden flex-col items-center gap-1 md:mt-5 md:flex"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-bg-panel text-content-muted transition-colors group-hover:border-content-faint group-hover:bg-bg-hover group-hover:text-content">
                <Icon name="close" size={16} />
              </span>
              <span className="text-[10.5px] font-semibold text-content-faint">
                {t("settings.escKey")}
              </span>
            </button>
          </div>
          <div
            key={resolvedSection}
            className="mx-auto w-full max-w-[820px] animate-settings-in px-5 py-7 md:px-12 md:py-10"
          >
            <div className="mb-4">
              {activeCategory && (
                <p className="mb-1 text-[12.5px] font-medium text-content-faint">
                  {t(activeCategory.labelKey, { defaultValue: activeCategory.id })}
                </p>
              )}
              <h2 className="flex items-center gap-3 text-[26px] font-bold tracking-tight text-content">
                {pageTitle}
              </h2>
              {error && (
                <p className="mt-3 flex items-center gap-2 rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-[12.5px] text-danger">
                  <Icon name="alert" size={14} />
                  {error}
                </p>
              )}
            </div>
            <div className="settings-content space-y-8">
              <SettingsPageTitleContext.Provider value={pageTitle}>
                {renderSettingsSection(resolvedSection)}
              </SettingsPageTitleContext.Provider>
            </div>
          </div>
        </main>
      </div>

      <ConfirmDialog
        open={logoutOpen}
        title={t("settings.logoutTitle")}
        description={t("settings.logoutDescription")}
        confirmLabel={t("settings.logout")}
        destructive
        loading={loggingOut}
        onCancel={() => setLogoutOpen(false)}
        onConfirm={() => {
          setLoggingOut(true);
          void logout({ eraseLocalData }).finally(() => {
            setLoggingOut(false);
            setLogoutOpen(false);
          });
        }}
      >
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border-subtle bg-bg-raised p-3 transition-colors hover:border-border">
          <input
            type="checkbox"
            checked={eraseLocalData}
            onChange={(event) => setEraseLocalData(event.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-brand"
          />
          <span className="min-w-0">
            <span className="block text-[13.5px] font-medium text-content">
              {t("settings.logoutErase")}
            </span>
            <span className="mt-0.5 block text-[12.5px] leading-[18px] text-content-faint">
              {t("settings.logoutEraseHint")}
            </span>
          </span>
        </label>
      </ConfirmDialog>
    </div>
  );
}
