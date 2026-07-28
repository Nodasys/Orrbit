import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  SETTINGS_CATEGORIES,
  filterSettingsNav,
  findSettingsNavItem,
  isNavItemInteractive,
  resolveSettingsSectionId,
} from "../settings/navigation.js";
import { api } from "../lib/api.js";
import { useAuthStore } from "../store/auth.js";
import { useSettingsStore } from "../store/settings.js";
import { useUiStore } from "../store/ui.js";
import { cn } from "../lib/cn.js";
import { Avatar } from "../components/ui/Avatar.js";
import { Button } from "../components/ui/Button.js";
import { Icon } from "../components/ui/Icons.js";
import { renderSettingsSection } from "../components/settings/SettingsSectionContent.js";
import { pushDismissHandler } from "../commands/dismiss.js";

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
  const [instanceAdminAllowed, setInstanceAdminAllowed] = useState(false);
  const [operatorAllowed, setOperatorAllowed] = useState(false);
  const resolvedSection = resolveSettingsSectionId(settingsSection);
  const filteredNav = useMemo(() => {
    const items = filterSettingsNav(query);
    return items.filter((item) => {
      if (item.id === "management.updates") return updatesAllowed;
      if (item.id === "instance.membersRoles") return instanceAdminAllowed;
      if (item.id === "data.backups") return operatorAllowed;
      return true;
    });
  }, [query, updatesAllowed, instanceAdminAllowed, operatorAllowed]);
  const activeItem = findSettingsNavItem(resolvedSection);

  useEffect(() => {
    void api
      .getUpdateAccess()
      .then((access) => {
        setUpdatesAllowed(access.allowed && access.serviceAvailable);
      })
      .catch(() => setUpdatesAllowed(false));
    void api
      .getInstancePermissions()
      .then(({ permissions }) => {
        const allowed =
          permissions.isInstanceOwner ||
          permissions.permissions.some((permission) =>
            ["view.users", "view.roles", "manage.user_roles"].includes(permission),
          );
        setInstanceAdminAllowed(allowed);
      })
      .catch(() => setInstanceAdminAllowed(false));
    void api
      .getOperationsAccess()
      .then(({ allowed }) => setOperatorAllowed(allowed))
      .catch(() => setOperatorAllowed(false));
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
    <div className="fixed inset-0 z-50 flex flex-col bg-bg">
      <header className="app-drag flex h-12 shrink-0 items-center justify-between border-b border-border bg-bg-panel px-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="app-no-drag rounded-md p-1.5 text-content-muted hover:bg-bg-hover hover:text-content md:hidden"
            onClick={() =>
              showContent ? setSettingsMobilePane("nav") : closeSettings()
            }
            aria-label={showContent ? t("settings.backToNav") : t("settings.closeSettings")}
          >
            <Icon name="chevron" size={18} className={showNav ? "-scale-x-100" : ""} />
          </button>
          <h1 className="text-sm font-semibold text-content">
            {t("settings.title", { defaultValue: "Settings" })}
          </h1>
        </div>
        <div className="app-no-drag flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              const eraseLocalData = window.confirm(
                "Remove this account's encrypted offline drafts, queued messages, and cache from this device?\n\nOK removes them. Cancel signs out but preserves them.",
              );
              void logout({ eraseLocalData });
            }}
          >
            {t("settings.logout", { defaultValue: "Log out" })}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="hidden md:inline-flex"
            onClick={closeSettings}
            aria-label={t("settings.closeSettings")}
          >
            <Icon name="close" size={16} />
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside
          className={cn(
            "flex w-full shrink-0 flex-col border-r border-border bg-bg-raised md:w-72",
            showContent && "hidden md:flex",
            showNav && "flex",
          )}
        >
          {user && (
            <div className="flex items-center gap-3 border-b border-border px-4 py-4">
              <Avatar name={user.displayName} avatarUrl={user.avatarUrl} size={40} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-content">{user.displayName}</p>
                <p className="truncate text-xs text-content-muted">{user.email}</p>
              </div>
            </div>
          )}

          <div className="border-b border-border px-3 py-3">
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
                className="h-9 w-full rounded-md border border-border bg-bg pl-8 pr-3 text-sm text-content placeholder:text-content-faint focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
              />
            </label>
          </div>

          <nav className="min-h-0 flex-1 overflow-y-auto px-2 py-2" aria-label="Settings">
            {SETTINGS_CATEGORIES.map((category) => {
              const items = filteredNav.filter((item) => item.category === category.id);
              if (items.length === 0) return null;
              return (
                <div key={category.id} className="mb-3">
                  <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-content-faint">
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
                            "flex w-full flex-col rounded-md px-2 py-2 text-left transition-colors",
                            "hover:bg-bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
                            resolvedSection === item.id && "bg-brand/10 text-content",
                            !interactive && "opacity-70",
                          )}
                          aria-current={resolvedSection === item.id ? "page" : undefined}
                        >
                          <span className="flex items-center gap-2 text-sm font-medium">
                            {t(item.labelKey, {
                              defaultValue: item.id.split(".").pop() ?? item.id,
                            })}
                            {!interactive && (
                              <span className="rounded border border-border px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-content-faint">
                                Later
                              </span>
                            )}
                          </span>
                          {item.descriptionKey && (
                            <span className="text-xs text-content-muted">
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
        </aside>

        <main
          className={cn(
            "min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto bg-bg",
            showNav && "hidden md:block",
            showContent && "block",
          )}
        >
          <div className="mx-auto w-full max-w-3xl px-4 py-6 md:px-8 md:py-8">
            <div className="mb-6">
              <h2 className="text-xl font-semibold text-content">
                {activeItem
                  ? t(activeItem.labelKey, {
                      defaultValue: activeItem.id.split(".").pop() ?? activeItem.id,
                    })
                  : settingsSection}
              </h2>
              {error && (
                <p className="mt-2 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-xs text-danger">
                  {error}
                </p>
              )}
            </div>
            {renderSettingsSection(resolvedSection)}
          </div>
        </main>
      </div>
    </div>
  );
}
