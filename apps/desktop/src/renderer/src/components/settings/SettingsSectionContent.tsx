import type { ReactNode } from "react";
import { findSettingsNavItem, resolveSettingsSectionId } from "../../settings/navigation.js";
import { DiagnosticsSection } from "./diagnostics/DiagnosticsSection.js";
import {
  MyAccountSection,
  PrivacySection,
  ProfileSection,
  SecuritySection,
} from "./sections/AccountSections.js";
import {
  AccessibilitySection,
  AdvancedSection,
  AppearanceSection,
  LanguageSection,
  NotificationsSection,
  PerformanceDataSection,
  SoundsSection,
  TextMediaSection,
  VoiceVideoSection,
  WindowsBackgroundSection,
} from "./sections/ApplicationSections.js";
import { ApplicationUpdatesSection } from "./sections/ApplicationUpdatesSection.js";
import { ConnectionsSection } from "./sections/ConnectionsSections.js";
import { CrashReportsSection, DesktopHealthSection } from "./sections/CrashReportSections.js";
import {
  AboutSection,
  ActivityHistorySection,
  BackupsSection,
  DataStorageSection,
  ExportDataSection,
  HelpCenterSection,
  IntegrationsUnavailableSection,
  LegalInformationSection,
  OpenSourceLicensesSection,
  PrivacyPolicySection,
  SystemStatusSection,
  TermsOfServiceSection,
  ThirdPartyNoticesSection,
} from "./sections/DataSupportSections.js";
import {
  FeatureRequestsSection,
  FeedbackInboxSection,
  ReportProblemSection,
} from "./sections/FeedbackSections.js";
import { InstanceMembersRolesSection } from "./sections/InstanceMembersRolesSection.js";
import { KeyboardShortcutsSection } from "./sections/KeyboardShortcutsSection.js";
import { LocalSearchSection } from "./sections/LocalSearchSection.js";
import { WorkspacesSection } from "./sections/WorkspaceSections.js";

function UnknownSection({ sectionId }: { sectionId: string }) {
  const item = findSettingsNavItem(sectionId);
  return (
    <p className="text-sm text-content-muted">Section not found: {item?.labelKey ?? sectionId}</p>
  );
}

export function renderSettingsSection(sectionId: string): ReactNode {
  const id = resolveSettingsSectionId(sectionId);
  switch (id) {
    case "account.myAccount":
      return <MyAccountSection />;
    case "account.profile":
      return <ProfileSection />;
    case "account.security":
      return <SecuritySection />;
    case "account.privacy":
      return <PrivacySection />;
    case "account.connections":
      return <ConnectionsSection />;
    case "application.appearance":
      return <AppearanceSection />;
    case "application.accessibility":
      return <AccessibilitySection />;
    case "application.language":
      return <LanguageSection />;
    case "application.notifications":
      return <NotificationsSection />;
    case "application.windows":
      return <WindowsBackgroundSection />;
    case "application.sounds":
      return <SoundsSection />;
    case "application.voiceVideo":
      return <VoiceVideoSection />;
    case "application.textMedia":
      return <TextMediaSection />;
    case "application.performance":
      return <PerformanceDataSection />;
    case "application.advanced":
      return <AdvancedSection />;
    case "management.updates":
      return <ApplicationUpdatesSection />;
    case "workspace.workspaces":
      return <WorkspacesSection />;
    case "workspace.integrations":
      return <IntegrationsUnavailableSection />;
    case "data.storage":
      return <DataStorageSection />;
    case "data.backups":
      return <BackupsSection />;
    case "data.activity":
      return <ActivityHistorySection />;
    case "data.export":
      return <ExportDataSection />;
    case "management.members":
      return <InstanceMembersRolesSection />;
    case "management.feedback":
      return <FeedbackInboxSection />;
    case "management.desktopHealth":
      return <DesktopHealthSection />;
    case "data.localSearch":
      return <LocalSearchSection />;
    case "data.crashReports":
      return <CrashReportsSection />;
    case "management.diagnostics":
      return <DiagnosticsSection />;
    case "management.about":
      return <AboutSection />;
    case "help.center":
      return <HelpCenterSection />;
    case "help.shortcuts":
      return <KeyboardShortcutsSection />;
    case "help.report":
      return <ReportProblemSection />;
    case "help.featureRequests":
      return <FeatureRequestsSection />;
    case "help.status":
      return <SystemStatusSection />;
    case "legal.privacy":
      return <PrivacyPolicySection />;
    case "legal.terms":
      return <TermsOfServiceSection />;
    case "legal.licenses":
      return <OpenSourceLicensesSection />;
    case "legal.notices":
      return <ThirdPartyNoticesSection />;
    case "legal.information":
      return <LegalInformationSection />;
    default:
      return <UnknownSection sectionId={id} />;
  }
}
