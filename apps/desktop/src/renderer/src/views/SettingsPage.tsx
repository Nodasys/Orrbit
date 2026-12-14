import { INSTANCE_PERMISSIONS } from "@orrbit/shared";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { pushDismissHandler } from "../commands/dismiss.js";
import { SettingsPageTitleContext } from "../components/settings/SettingsControls.js";
import { renderSettingsSection } from "../components/settings/SettingsSectionContent.js";
import { Avatar } from "../components/ui/Avatar.js";
import { Icon } from "../components/ui/Icons.js";
import { api } from "../lib/api.js";
import { cn } from "../lib/cn.js";
import {
  filterSettingsNav,
  findSettingsNavItem,
  isNavItemInteractive,
  resolveSettingsSectionId,
  SETTINGS_CATEGORIES,
} from "../settings/navigation.js";
import { useAuthStore } from "../store/auth.js";
import { useSettingsStore } from "../store/settings.js";
import { useUiStore } from "../store/ui.js";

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

  const [query, setQuery] = useState("");
  const [updatesAllowed, setUpdatesAllowed] = useState(false);
  const [operatorAllowed, setOperatorAllowed] = useState(false);
  const [instanceAdminAllowed, setInstanceAdminAllowed] = useState(false);
  const resolvedSection = resolveSettingsSectionId(settingsSection);
  const filteredNav = useMemo(() => {
    const items = filterSettingsNav(query);
    return items.filter((item) => {
      if (item.id === "management.updates") return updatesAllowed;
      if (item.id === "data.backups") return operatorAllowed;
      if (item.id === "management.members") return instanceAdminAllowed;
      return true;
    });
  }, [query, updatesAllowed, operatorAllowed, instanceAdminAllowed]);
  const activeItem = findSettingsNavItem(resolvedSection);
  const pageTitle = activeItem
    ? t(activeItem.labelKey, { defaultValue: activeItem.id.split(".").pop() ?? activeItem.id })
    : settingsSection;

  useEffect(() => {
    void api
      .getUpdateAccess()
      .then((access) => {
        setUpdatesAllowed(access.allowed && access.serviceAvailable);
      })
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

  const selectSection = (sectionId: string) => {
    setSettingsSection(sectionId);
    setSettingsMobilePane("content");
  };

  const showNav = settingsMobilePane === "nav";
  const showContent = settingsMobilePane === "content";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1">
        <aside
          className={cn(
            "flex w-full shrink-0 flex-col border-r border-border-subtle bg-bg-raised md:w-64",
            showContent && "hidden md:flex",
            showNav && "flex",
          )}
        >
          <div className="flex h-12 shrink-0 items-center gap-1 border-b border-border-subtle pl-2 pr-2">
            <button
              type="button"
              className="rounded-md p-1.5 text-content-muted hover:bg-bg-hover hover:text-content md:hidden"
              onClick={() => (showContent ? setSettingsMobilePane("nav") : closeSettings())}
              aria-label={showContent ? t("settings.backToNav") : t("settings.closeSettings")}
            >
              <Icon name="chevron" size={18} className={showNav ? "-scale-x-100" : ""} />
            </button>
            <h1 className="flex-1 px-2 text-[15px] font-semibold text-content">
              {t("settings.title", { defaultValue: "Settings" })}
            </h1>
            <button
              type="button"
              onClick={() => void closeSettings()}
              aria-label={t("settings.closeSettings")}
              title={t("settings.closeSettings")}
              className="rounded-md p-1.5 text-content-faint hover:bg-bg-hover hover:text-content"
            >
              <Icon name="close" size={16} />
            </button>
          </div>

          {user && (
            <div className="flex items-center gap-3 px-4 pb-1 pt-4">
              <Avatar name={user.displayName} avatarUrl={user.avatarUrl} size={36} />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-content">{user.displayName}</p>
                <p className="truncate text-xs text-content-faint">{user.email}</p>
              </div>
            </div>
          )}

          <div className="px-3 py-3">
            <label className="relative block">
              <Icon
                name="search"
                size={14}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-content-faint"
              />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("settings.searchPlaceholder", { defaultValue: "Search settings" })}
                className="h-8 w-full rounded-md border border-border-subtle bg-bg pl-8 pr-3 text-[13px] text-content placeholder:text-content-faint focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
              />
            </label>
          </div>

          <nav
            className="min-h-0 flex-1 overflow-y-auto px-2 pb-2"
            aria-label={t("settings.title", { defaultValue: "Settings" })}
          >
            {SETTINGS_CATEGORIES.map((category) => {
              const items = filteredNav.filter((item) => item.category === category.id);
              if (items.length === 0) return null;
              return (
                <div key={category.id} className="mb-3">
                  <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-content-faint">
                    {t(category.labelKey, {
                      defaultValue: category.id,
                    })}
                  </p>
                  <ul className="flex flex-col gap-0.5">
                    {items.map((item) => {
                      const interactive = isNavItemInteractive(item);
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => selectSection(item.id)}
                            className={cn(
                              "flex w-full flex-col rounded-md px-2 py-1.5 text-left transition-colors",
                              "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
                              resolvedSection === item.id
                                ? "bg-bg-hover text-content"
                                : "text-content-muted hover:bg-bg-hover/60 hover:text-content",
                              !interactive && "opacity-70",
                            )}
                            aria-current={resolvedSection === item.id ? "page" : undefined}
                          >
                            <span className="flex items-center gap-2 text-[13.5px] font-medium">
                              {t(item.labelKey, {
                                defaultValue: item.id.split(".").pop() ?? item.id,
                              })}
                              {!interactive && (
                                <span className="rounded border border-border px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-content-faint">
                                  {t("settings.comingLater")}
                                </span>
                              )}
                            </span>
                            {item.descriptionKey && (
                              <span className="text-xs font-normal text-content-faint">
                                {t(item.descriptionKey)}
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </nav>
          <div className="border-t border-border-subtle p-2">
            <button
              type="button"
              onClick={() => {
                const eraseLocalData = window.confirm(t("settings.logoutConfirm"));
                void logout({ eraseLocalData });
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13.5px] font-medium text-danger hover:bg-danger/10"
            >
              {t("settings.logout", { defaultValue: "Log out" })}
            </button>
          </div>
        </aside>

        <main
          className={cn(
            "min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto",
            showNav && "hidden md:block",
            showContent && "block",
          )}
        >
          <div className="mx-auto w-full max-w-3xl px-4 py-6 md:px-10 md:py-10">
            <div className="mb-8">
              <h2 className="text-2xl font-semibold tracking-tight text-content">{pageTitle}</h2>
              {error && (
                <p className="mt-2 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger">
                  {error}
                </p>
              )}
            </div>
            <SettingsPageTitleContext.Provider value={pageTitle}>
              {renderSettingsSection(resolvedSection)}
            </SettingsPageTitleContext.Provider>
          </div>
        </main>
      </div>
    </div>
  );
}
