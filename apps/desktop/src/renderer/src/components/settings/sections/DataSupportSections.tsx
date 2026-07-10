import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AppMetadata } from "../../../../../preload/bridge-types.js";
import { useSettingsStore } from "../../../store/settings.js";
import { Button } from "../../ui/Button.js";
import { Spinner } from "../../ui/Spinner.js";
import {
  SaveFeedback,
  SettingsRow,
  SettingsSection,
  SliderRow,
  ToggleRow,
} from "../SettingsControls.js";

const EXPORT_SECTIONS = [
  { value: "account", label: "Account" },
  { value: "profile", label: "Profile" },
  { value: "messages", label: "Messages" },
  { value: "files", label: "Files" },
  { value: "workspaces", label: "Workspaces" },
  { value: "loginHistory", label: "Login history" },
] as const;

export function DataStorageSection() {
  const { t } = useTranslation();
  const storage = useSettingsStore((s) => s.preferenceDocument.storage);
  const updatePreferenceSection = useSettingsStore((s) => s.updatePreferenceSection);
  const saveState = useSettingsStore((s) => s.saveState);

  return (
    <SettingsSection
      title={t("settings.nav.dataStorage", { defaultValue: "Data and storage" })}
      description="Control downloads and local cache usage."
      action={<SaveFeedback state={saveState} />}
    >
      <ToggleRow
        label="Auto-download images"
        checked={storage.autoDownloadImages}
        onChange={(autoDownloadImages) =>
          void updatePreferenceSection("storage", { autoDownloadImages })
        }
      />
      <ToggleRow
        label="Auto-download files"
        checked={storage.autoDownloadFiles}
        onChange={(autoDownloadFiles) =>
          void updatePreferenceSection("storage", { autoDownloadFiles })
        }
      />
      <ToggleRow
        label="Data saver"
        description="Reduce bandwidth by limiting automatic downloads."
        checked={storage.dataSaver}
        onChange={(dataSaver) => void updatePreferenceSection("storage", { dataSaver })}
      />
      <SliderRow
        label="Max cache size"
        value={storage.maxCacheMb}
        min={128}
        max={2048}
        step={128}
        formatValue={(value) => `${value} MB`}
        onChange={(maxCacheMb) => void updatePreferenceSection("storage", { maxCacheMb })}
      />
    </SettingsSection>
  );
}

export function ActivityHistorySection() {
  const { t } = useTranslation();
  const activityEvents = useSettingsStore((s) => s.activityEvents);
  const activityCursor = useSettingsStore((s) => s.activityCursor);
  const loadActivity = useSettingsStore((s) => s.loadActivity);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    void loadActivity(true);
  }, [loadActivity]);

  const loadMore = async () => {
    setLoading(true);
    await loadActivity(false);
    setLoading(false);
  };

  return (
    <SettingsSection
      title={t("settings.nav.activityHistory", { defaultValue: "Activity history" })}
      description="Recent security and account events."
    >
      {activityEvents.length === 0 ? (
        <p className="px-4 py-4 text-sm text-content-muted">No activity recorded yet.</p>
      ) : (
        activityEvents.map((event) => (
          <SettingsRow
            key={event.id}
            label={event.action}
            description={new Date(event.createdAt).toLocaleString()}
          >
            <span className="text-xs text-content-faint">
              {event.targetType ?? "account"}
            </span>
          </SettingsRow>
        ))
      )}
      {activityCursor && (
        <div className="border-t border-border px-4 py-3">
          <Button size="sm" variant="subtle" loading={loading} onClick={() => void loadMore()}>
            Load more
          </Button>
        </div>
      )}
    </SettingsSection>
  );
}

export function ExportDataSection() {
  const { t } = useTranslation();
  const exportJobs = useSettingsStore((s) => s.exportJobs);
  const requestExport = useSettingsStore((s) => s.requestExport);
  const downloadExport = useSettingsStore((s) => s.downloadExport);
  const refreshExports = useSettingsStore((s) => s.refreshExports);
  const saveState = useSettingsStore((s) => s.saveState);
  const capabilities = useSettingsStore((s) => s.capabilities);
  const [selected, setSelected] = useState<string[]>(["account", "profile"]);

  useEffect(() => {
    void refreshExports();
  }, [refreshExports]);

  const toggleSection = (section: string) => {
    setSelected((current) =>
      current.includes(section)
        ? current.filter((item) => item !== section)
        : [...current, section],
    );
  };

  const localExportAvailable = capabilities?.available.localJsonExport ?? true;

  return (
    <SettingsSection
      title={t("settings.nav.exportData", { defaultValue: "Export data" })}
      description="Download a copy of your Orrbit data."
      action={<SaveFeedback state={saveState} />}
    >
      {!localExportAvailable && (
        <p className="border-b border-border px-4 py-3 text-xs text-content-muted">
          {capabilities?.unavailable.localJsonExport?.reason ??
            "Data export is temporarily unavailable."}
        </p>
      )}
      <div className="border-b border-border px-4 py-3">
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-content-faint">
          Sections to include
        </p>
        <div className="flex flex-wrap gap-2">
          {EXPORT_SECTIONS.map((section) => (
            <label
              key={section.value}
              className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border px-2 py-1 text-xs text-content-muted"
            >
              <input
                type="checkbox"
                checked={selected.includes(section.value)}
                onChange={() => toggleSection(section.value)}
                className="accent-brand"
              />
              {section.label}
            </label>
          ))}
        </div>
        <Button
          size="sm"
          className="mt-3"
          disabled={!localExportAvailable || selected.length === 0}
          onClick={() =>
            void requestExport({
              sections: selected as Array<
                "account" | "profile" | "messages" | "files" | "workspaces" | "loginHistory"
              >,
            })
          }
        >
          Request export
        </Button>
      </div>
      {exportJobs.length === 0 ? (
        <p className="px-4 py-4 text-sm text-content-muted">No export jobs yet.</p>
      ) : (
        exportJobs.map((job) => (
          <SettingsRow
            key={job.id}
            label={`Export ${new Date(job.createdAt).toLocaleDateString()}`}
            description={`Status: ${job.status} · Sections: ${job.sections.join(", ")}`}
          >
            {job.downloadAvailable ? (
              <Button size="sm" variant="subtle" onClick={() => void downloadExport(job.id)}>
                Download
              </Button>
            ) : (
              <span className="text-xs text-content-faint">{job.status}</span>
            )}
          </SettingsRow>
        ))
      )}
    </SettingsSection>
  );
}

export function HelpCenterSection() {
  const { t } = useTranslation();

  const links = [
    {
      label: "Documentation",
      href: "https://github.com/nodasys/orrbit",
      description: "Guides and API reference.",
    },
    {
      label: "Keyboard shortcuts",
      href: "#",
      description: "Coming soon in the desktop app.",
    },
    {
      label: "Community",
      href: "mailto:support@nodasys.com",
      description: "Contact the Nodasys team.",
    },
  ];

  return (
    <SettingsSection
      title={t("settings.nav.helpCenter", { defaultValue: "Help center" })}
      description="Documentation and support resources."
    >
      {links.map((link) => (
        <SettingsRow key={link.label} label={link.label} description={link.description}>
          <a
            href={link.href}
            className="text-sm text-brand hover:underline"
            target={link.href.startsWith("http") ? "_blank" : undefined}
            rel={link.href.startsWith("http") ? "noreferrer" : undefined}
          >
            Open
          </a>
        </SettingsRow>
      ))}
    </SettingsSection>
  );
}

export function ReportProblemSection() {
  const { t } = useTranslation();
  const [subject, setSubject] = useState("");
  const [details, setDetails] = useState("");
  const [sent, setSent] = useState(false);

  const submit = () => {
    const body = encodeURIComponent(details);
    const mailSubject = encodeURIComponent(subject || "Orrbit desktop issue");
    window.location.href = `mailto:support@nodasys.com?subject=${mailSubject}&body=${body}`;
    setSent(true);
  };

  return (
    <SettingsSection
      title={t("settings.nav.reportProblem", { defaultValue: "Report a problem" })}
      description="Describe what happened so we can investigate."
    >
      <div className="flex flex-col gap-3 px-4 py-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-content-muted">Subject</span>
          <input
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            className="h-9 rounded-md border border-border bg-bg px-3 text-sm text-content focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-content-muted">Details</span>
          <textarea
            rows={5}
            value={details}
            onChange={(event) => setDetails(event.target.value)}
            placeholder="Steps to reproduce, expected behavior, and screenshots if helpful."
            className="rounded-md border border-border bg-bg px-3 py-2 text-sm text-content placeholder:text-content-faint focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
        </label>
        <div className="flex items-center gap-3">
          <Button size="sm" onClick={submit} disabled={!details.trim()}>
            Open email draft
          </Button>
          {sent && (
            <span className="text-xs text-content-muted">
              Your email client should open with a pre-filled message.
            </span>
          )}
        </div>
      </div>
    </SettingsSection>
  );
}

export function AboutSection() {
  const { t } = useTranslation();
  const [metadata, setMetadata] = useState<AppMetadata | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void window.orrbit.app
      .metadata()
      .then(setMetadata)
      .finally(() => setLoading(false));
  }, []);

  return (
    <SettingsSection
      title={t("settings.nav.about", { defaultValue: "About Orrbit" })}
      description="Application version and environment details."
    >
      {loading ? (
        <div className="flex justify-center px-4 py-6">
          <Spinner />
        </div>
      ) : metadata ? (
        <>
          <SettingsRow label="Application">{metadata.name}</SettingsRow>
          <SettingsRow label="Version">{metadata.version}</SettingsRow>
          <SettingsRow label="Platform">{metadata.platform}</SettingsRow>
          <SettingsRow label="Build">
            {metadata.isPackaged ? "Production" : "Development"}
          </SettingsRow>
          <SettingsRow label="User data">{metadata.userDataPath}</SettingsRow>
        </>
      ) : (
        <p className="px-4 py-4 text-sm text-content-muted">
          Could not load application metadata.
        </p>
      )}
    </SettingsSection>
  );
}
