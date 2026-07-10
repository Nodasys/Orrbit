import type { ReactNode } from "react";
import { findSettingsNavItem } from "../../settings/navigation.js";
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
  DevicesSection,
  LanguageSection,
  NotificationsSection,
  SoundsSection,
  TextMediaSection,
  VoiceVideoSection,
} from "./sections/ApplicationSections.js";
import {
  AboutSection,
  ActivityHistorySection,
  DataStorageSection,
  ExportDataSection,
  HelpCenterSection,
  ReportProblemSection,
} from "./sections/DataSupportSections.js";
import {
  ConnectedAppsSection,
  IntegrationsSection,
  MembersSection,
  RolesSection,
  WorkspacesSection,
} from "./sections/WorkspaceSections.js";

function UnknownSection({ sectionId }: { sectionId: string }) {
  const item = findSettingsNavItem(sectionId);
  return (
    <p className="text-sm text-content-muted">
      Section not found: {item?.labelKey ?? sectionId}
    </p>
  );
}

export function renderSettingsSection(sectionId: string): ReactNode {
  switch (sectionId) {
    case "account.myAccount":
      return <MyAccountSection />;
    case "account.profile":
      return <ProfileSection />;
    case "account.security":
      return <SecuritySection />;
    case "account.privacy":
      return <PrivacySection />;
    case "application.appearance":
      return <AppearanceSection />;
    case "application.accessibility":
      return <AccessibilitySection />;
    case "application.language":
      return <LanguageSection />;
    case "application.notifications":
      return <NotificationsSection />;
    case "application.sounds":
      return <SoundsSection />;
    case "application.devices":
      return <DevicesSection />;
    case "application.voiceVideo":
      return <VoiceVideoSection />;
    case "application.textMedia":
      return <TextMediaSection />;
    case "application.advanced":
      return <AdvancedSection />;
    case "workspace.workspaces":
      return <WorkspacesSection />;
    case "workspace.members":
      return <MembersSection />;
    case "workspace.roles":
      return <RolesSection />;
    case "workspace.integrations":
      return <IntegrationsSection />;
    case "workspace.connectedApps":
      return <ConnectedAppsSection />;
    case "data.storage":
      return <DataStorageSection />;
    case "data.activity":
      return <ActivityHistorySection />;
    case "data.export":
      return <ExportDataSection />;
    case "support.help":
      return <HelpCenterSection />;
    case "support.report":
      return <ReportProblemSection />;
    case "support.about":
      return <AboutSection />;
    default:
      return <UnknownSection sectionId={sectionId} />;
  }
}
