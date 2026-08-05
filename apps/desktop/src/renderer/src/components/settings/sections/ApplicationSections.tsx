import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { GlobalShortcutStatus } from "../../../../../preload/bridge-types.js";
import { useDataSaver } from "../../../hooks/useDataSaver.js";
import { config } from "../../../lib/config.js";
import { playTestSound } from "../../../lib/sound.js";
import { SAFE_ACCENT_OPTIONS } from "../../../lib/themes.js";
import { getUserFacingErrorMessage } from "../../../lib/user-facing-error.js";
import { useAppActivityStore } from "../../../store/app-activity.js";
import { useSettingsStore } from "../../../store/settings.js";
import { useUiStore } from "../../../store/ui.js";
import { Button } from "../../ui/Button.js";
import { LanguageSelect } from "../LanguageSelect.js";
import {
  ComingLaterRow,
  ConfirmDialog,
  SaveFeedback,
  SectionNavLink,
  SelectRow,
  SettingsRow,
  SettingsSection,
  SliderRow,
  TextFieldRow,
  ToggleRow,
} from "../SettingsControls.js";
import { ThemePicker } from "../ThemePicker.js";

const ACCENT_COLORS = [
  { value: "#f97316", label: "Orange" },
  { value: "#5b7cfa", label: "Blue" },
  { value: "#22c55e", label: "Green" },
  { value: "#e0407e", label: "Pink" },
  { value: "#8b5cf6", label: "Purple" },
  { value: "#0ea5e9", label: "Sky" },
  { value: "#f59e0b", label: "Amber" },
].filter((option) => SAFE_ACCENT_OPTIONS.includes(option.value));

export function AppearanceSection() {
  const { t } = useTranslation();
  const machine = useSettingsStore((s) => s.machine);
  const updateMachine = useSettingsStore((s) => s.updateMachine);
  const saveState = useSettingsStore((s) => s.saveState);

  if (!machine) return null;

  return (
    <SettingsSection
      title={t("settings.nav.appearance", { defaultValue: "Appearance" })}
      description={t("settings.appearance.description")}
      action={<SaveFeedback state={saveState} />}
    >
      <ThemePicker
        value={machine.appearance}
        onChange={(appearance) => void updateMachine({ appearance })}
      />
      <SelectRow
        label={t("settings.appearance.accentColor")}
        value={machine.accentColor}
        options={ACCENT_COLORS}
        onChange={(accentColor) => void updateMachine({ accentColor })}
      />
      <SelectRow
        label={t("settings.appearance.messageDensity")}
        value={machine.messageDensity}
        options={[
          {
            value: "comfortable",
            label: t("settings.appearance.densityComfortable", { defaultValue: "Comfortable" }),
          },
          {
            value: "compact",
            label: t("settings.appearance.densityCompact", { defaultValue: "Compact" }),
          },
        ]}
        onChange={(messageDensity) =>
          void updateMachine({ messageDensity: messageDensity as typeof machine.messageDensity })
        }
      />
      <SelectRow
        label={t("settings.appearance.borderIntensity", { defaultValue: "Border intensity" })}
        value={machine.borderIntensity}
        options={[
          {
            value: "subtle",
            label: t("settings.appearance.borderSubtle", { defaultValue: "Subtle" }),
          },
          {
            value: "normal",
            label: t("settings.appearance.borderNormal", { defaultValue: "Normal" }),
          },
          {
            value: "strong",
            label: t("settings.appearance.borderStrong", { defaultValue: "Strong" }),
          },
        ]}
        onChange={(borderIntensity) =>
          void updateMachine({ borderIntensity: borderIntensity as typeof machine.borderIntensity })
        }
      />
      <SelectRow
        label={t("settings.appearance.sidebarSize")}
        value={machine.sidebarSize}
        options={[
          { value: "compact", label: "Compact" },
          { value: "default", label: "Default" },
          { value: "wide", label: "Wide" },
        ]}
        onChange={(sidebarSize) =>
          void updateMachine({ sidebarSize: sidebarSize as typeof machine.sidebarSize })
        }
      />
      <SliderRow
        label={t("settings.fontScale", { defaultValue: "Text size" })}
        value={machine.fontScale}
        min={0.9}
        max={1.3}
        step={0.05}
        formatValue={(value) => `${Math.round(value * 100)}%`}
        onChange={(fontScale) => void updateMachine({ fontScale })}
      />
      <SliderRow
        label="Interface zoom"
        value={machine.interfaceZoom}
        min={0.85}
        max={2}
        step={0.05}
        formatValue={(value) => `${Math.round(value * 100)}%`}
        onChange={(interfaceZoom) => void updateMachine({ interfaceZoom })}
      />
      <ToggleRow
        label="Rounded corners"
        checked={machine.roundedCorners}
        onChange={(roundedCorners) => void updateMachine({ roundedCorners })}
      />
      <ToggleRow
        label={t("settings.appearance.reducedTransparency", {
          defaultValue: "Reduced transparency",
        })}
        checked={machine.reducedTransparency}
        onChange={(reducedTransparency) => void updateMachine({ reducedTransparency })}
      />
      <ToggleRow
        label={t("settings.appearance.showAvatars")}
        checked={machine.showAvatars}
        onChange={(showAvatars) => void updateMachine({ showAvatars })}
      />
      <ToggleRow
        label="Show timestamps"
        checked={machine.showTimestamps}
        onChange={(showTimestamps) => void updateMachine({ showTimestamps })}
      />
      <ToggleRow
        label={t("layout.showOperationsDesk")}
        checked={!machine.operationsDeskCollapsed}
        onChange={(visible) => void updateMachine({ operationsDeskCollapsed: !visible })}
      />
      <ToggleRow
        label="Show member list"
        checked={machine.showMemberList}
        onChange={(showMemberList) => void updateMachine({ showMemberList })}
      />
    </SettingsSection>
  );
}

export function AccessibilitySection() {
  const { t } = useTranslation();
  const machine = useSettingsStore((s) => s.machine);
  const updateMachine = useSettingsStore((s) => s.updateMachine);
  const saveState = useSettingsStore((s) => s.saveState);

  if (!machine) return null;

  return (
    <SettingsSection
      title={t("settings.nav.accessibility", { defaultValue: "Accessibility" })}
      description={t("desktopSystems.accessibility.description")}
      action={<SaveFeedback state={saveState} />}
    >
      <ToggleRow
        label={t("settings.reducedMotion", { defaultValue: "Reduce motion" })}
        description={t("desktopSystems.accessibility.motionDescription")}
        checked={machine.reducedMotion || machine.disableAnimations}
        onChange={(reducedMotion) =>
          void updateMachine({ reducedMotion, disableAnimations: reducedMotion })
        }
      />
      <ToggleRow
        label={t("settings.highContrast", { defaultValue: "High contrast" })}
        checked={machine.highContrast}
        onChange={(highContrast) => void updateMachine({ highContrast })}
      />
      <ToggleRow
        label={t("desktopSystems.accessibility.focus")}
        checked={machine.focusIndicators}
        onChange={(focusIndicators) => void updateMachine({ focusIndicators })}
      />
      <ToggleRow
        label={t("desktopSystems.accessibility.dyslexia")}
        checked={machine.dyslexiaFont}
        onChange={(dyslexiaFont) => void updateMachine({ dyslexiaFont })}
      />
      <SelectRow
        label={t("desktopSystems.accessibility.colorFilter")}
        value={machine.colorBlindFilter}
        options={[
          { value: "none", label: t("desktopSystems.accessibility.none") },
          { value: "protanopia", label: "Protanopia" },
          { value: "deuteranopia", label: "Deuteranopia" },
          { value: "tritanopia", label: "Tritanopia" },
        ]}
        onChange={(colorBlindFilter) =>
          void updateMachine({
            colorBlindFilter: colorBlindFilter as typeof machine.colorBlindFilter,
          })
        }
      />
      <ToggleRow
        label={t("desktopSystems.accessibility.pauseAnimated")}
        checked={machine.pauseAnimatedMediaInBackground}
        onChange={(pauseAnimatedMediaInBackground) =>
          void updateMachine({ pauseAnimatedMediaInBackground })
        }
      />
      <ToggleRow
        label={t("desktopSystems.accessibility.announceMessages")}
        checked={machine.announceNewMessages}
        onChange={(announceNewMessages) => void updateMachine({ announceNewMessages })}
      />
      <ToggleRow
        label={t("desktopSystems.accessibility.announceConnection")}
        checked={machine.announceConnectionChanges}
        onChange={(announceConnectionChanges) => void updateMachine({ announceConnectionChanges })}
      />
      <SliderRow
        label={t("desktopSystems.accessibility.textSize")}
        value={machine.fontScale}
        min={0.8}
        max={1.5}
        step={0.05}
        formatValue={(value) => `${Math.round(value * 100)}%`}
        onChange={(fontScale) => void updateMachine({ fontScale })}
      />
      <SliderRow
        label={t("desktopSystems.accessibility.zoom")}
        value={machine.interfaceZoom}
        min={0.85}
        max={2}
        step={0.05}
        formatValue={(value) => `${Math.round(value * 100)}%`}
        onChange={(interfaceZoom) => void updateMachine({ interfaceZoom })}
      />
      <SectionNavLink
        label={t("settings.nav.keyboardShortcuts")}
        description={t("desktopSystems.accessibility.shortcutDescription")}
        onClick={() => useUiStore.getState().setSettingsSection("help.shortcuts")}
      />
      <ComingLaterRow
        label="Captions"
        reason="Captions require media playback support that is not ready yet."
      />
      <ComingLaterRow
        label="Autoplay media"
        reason="Use Messages and media / Data saver for playback preferences."
      />
    </SettingsSection>
  );
}

export function LanguageSection() {
  const { t } = useTranslation();
  const machine = useSettingsStore((s) => s.machine);
  const updateMachine = useSettingsStore((s) => s.updateMachine);
  const saveState = useSettingsStore((s) => s.saveState);

  if (!machine) return null;

  const timeZones = [
    "UTC",
    "Europe/Paris",
    "Europe/London",
    "America/New_York",
    "America/Los_Angeles",
    "Asia/Tokyo",
  ];

  return (
    <SettingsSection
      title={t("settings.nav.language", { defaultValue: "Language and region" })}
      description={t("settings.languageDescription")}
      action={<SaveFeedback state={saveState} />}
    >
      <SettingsRow label={t("settings.language")}>
        <LanguageSelect
          value={machine.language}
          onChange={(language) => void updateMachine({ language })}
          showHint={false}
        />
      </SettingsRow>
      <SelectRow
        label={t("settings.region.spellcheckLanguage")}
        value={machine.spellcheckLanguage}
        options={[
          { value: "en", label: t("settings.english") },
          { value: "fr", label: t("settings.french") },
        ]}
        onChange={(spellcheckLanguage) =>
          void updateMachine({
            spellcheckLanguage: spellcheckLanguage as typeof machine.spellcheckLanguage,
          })
        }
      />
      <SelectRow
        label={t("settings.region.timeZone")}
        value={machine.timeZone}
        options={timeZones.map((zone) => ({ value: zone, label: zone }))}
        onChange={(timeZone) => void updateMachine({ timeZone })}
      />
      <SelectRow
        label={t("settings.region.dateFormat")}
        value={machine.dateFormat}
        options={[
          { value: "mdy", label: t("settings.region.dateMdy") },
          { value: "dmy", label: t("settings.region.dateDmy") },
          { value: "ymd", label: t("settings.region.dateYmd") },
        ]}
        onChange={(dateFormat) =>
          void updateMachine({ dateFormat: dateFormat as typeof machine.dateFormat })
        }
      />
      <SelectRow
        label={t("settings.region.timeFormat")}
        value={machine.timeFormat}
        options={[
          { value: "12h", label: t("settings.region.time12h") },
          { value: "24h", label: t("settings.region.time24h") },
        ]}
        onChange={(timeFormat) =>
          void updateMachine({ timeFormat: timeFormat as typeof machine.timeFormat })
        }
      />
      <SelectRow
        label={t("settings.region.firstDayOfWeek")}
        value={machine.firstDayOfWeek}
        options={[
          { value: "sunday", label: t("settings.region.sunday") },
          { value: "monday", label: t("settings.region.monday") },
        ]}
        onChange={(firstDayOfWeek) =>
          void updateMachine({
            firstDayOfWeek: firstDayOfWeek as typeof machine.firstDayOfWeek,
          })
        }
      />
      <p className="border-t border-border px-4 py-3 text-xs text-content-faint">
        {t("settings.languageHint")}
      </p>
    </SettingsSection>
  );
}

export function NotificationsSection() {
  const { t } = useTranslation();
  const notifications = useSettingsStore((s) => s.notifications);
  const updateNotifications = useSettingsStore((s) => s.updateNotifications);
  const saveState = useSettingsStore((s) => s.saveState);
  const loading = useSettingsStore((s) => s.loading);
  const setSettingsSection = useUiStore((s) => s.setSettingsSection);

  if (loading && !notifications) {
    return <p className="text-sm text-content-muted">Loading notification settings…</p>;
  }
  if (!notifications) {
    return (
      <p className="text-sm text-content-muted">
        Notification preferences are unavailable right now.
      </p>
    );
  }

  return (
    <SettingsSection
      title={t("settings.nav.notifications", { defaultValue: "Notifications" })}
      description="Choose how and when Orrbit alerts you. Sound volume is under Sounds."
      action={<SaveFeedback state={saveState} />}
    >
      <ToggleRow
        label="Desktop notifications"
        checked={notifications.desktop}
        onChange={(desktop) => void updateNotifications({ desktop })}
      />
      <ToggleRow
        label="Notification sounds"
        description="Server preference for whether alerts may play sound. Device mute/volume is under Sounds."
        checked={notifications.sounds}
        onChange={(sounds) => void updateNotifications({ sounds })}
      />
      <SectionNavLink
        label={t("settings.nav.sounds", { defaultValue: "Sounds" })}
        description="Master mute, volume, and test tone for this device."
        onClick={() => setSettingsSection("application.sounds")}
      />
      <ToggleRow
        label="Personal mentions"
        checked={notifications.personalMentions}
        onChange={(personalMentions) => void updateNotifications({ personalMentions })}
      />
      <ToggleRow
        label="Replies to my messages"
        checked={notifications.replies}
        onChange={(replies) => void updateNotifications({ replies })}
      />
      <ToggleRow
        label="Followed conversations & threads"
        checked={notifications.followedConversations}
        onChange={(followedConversations) => void updateNotifications({ followedConversations })}
      />
      <ToggleRow
        label="Direct messages"
        checked={notifications.directMessages}
        onChange={(directMessages) => void updateNotifications({ directMessages })}
      />
      <ToggleRow
        label="Group / channel messages"
        checked={notifications.groupMessages}
        onChange={(groupMessages) => void updateNotifications({ groupMessages })}
      />
      <ToggleRow
        label="Mentions only (channels)"
        checked={notifications.mentionsOnly}
        onChange={(mentionsOnly) => void updateNotifications({ mentionsOnly })}
      />
      <ToggleRow
        label="Workspace activity"
        checked={notifications.workspace}
        onChange={(workspace) => void updateNotifications({ workspace })}
      />
      <ToggleRow
        label="Security alerts"
        checked={notifications.security}
        onChange={(security) => void updateNotifications({ security })}
      />
      <ToggleRow
        label="Show message preview"
        checked={notifications.preview}
        onChange={(preview) => void updateNotifications({ preview })}
      />
      <ToggleRow
        label="Show taskbar badge"
        checked={notifications.showTaskbarBadge}
        onChange={(showTaskbarBadge) => void updateNotifications({ showTaskbarBadge })}
      />
      <ToggleRow
        label="Suppress mentions while muted"
        checked={notifications.suppressMentionsWhileMuted}
        onChange={(suppressMentionsWhileMuted) =>
          void updateNotifications({ suppressMentionsWhileMuted })
        }
      />
      <SliderRow
        label="Banner duration"
        value={notifications.durationSeconds}
        min={1}
        max={60}
        step={1}
        formatValue={(value) => `${value}s`}
        onChange={(durationSeconds) => void updateNotifications({ durationSeconds })}
      />
    </SettingsSection>
  );
}

function pauseUntil(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

export function WindowsBackgroundSection() {
  const { t } = useTranslation();
  const machine = useSettingsStore((s) => s.machine);
  const notifications = useSettingsStore((s) => s.notifications);
  const updateMachine = useSettingsStore((s) => s.updateMachine);
  const updateNotifications = useSettingsStore((s) => s.updateNotifications);
  const saveState = useSettingsStore((s) => s.saveState);
  const [shortcut, setShortcut] = useState<GlobalShortcutStatus | null>(null);
  const [shortcutDraft, setShortcutDraft] = useState("");
  useEffect(() => {
    void window.orrbit.globalShortcut.get().then(setShortcut);
    return window.orrbit.globalShortcut.subscribe(setShortcut);
  }, []);
  useEffect(() => {
    if (machine) setShortcutDraft(machine.globalShortcutAccelerator);
  }, [machine?.globalShortcutAccelerator, machine]);
  if (!machine) return null;

  const paused =
    machine.notificationPauseUntil === "indefinite" ||
    (machine.notificationPauseUntil != null &&
      Date.parse(machine.notificationPauseUntil) > Date.now());
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(8, 0, 0, 0);

  return (
    <div className="flex flex-col gap-6">
      <SettingsSection
        title="Windows and background behavior"
        description="Choose how Orrbit uses the notification area and Windows taskbar."
        action={<SaveFeedback state={saveState} />}
      >
        <ToggleRow
          label="Show Orrbit in the system tray"
          checked={machine.showTray}
          onChange={(showTray) => void updateMachine({ showTray })}
        />
        <ToggleRow
          label={t("desktopSystems.shortcut.enabled")}
          description={t("desktopSystems.shortcut.description")}
          checked={machine.globalShortcutEnabled}
          onChange={(globalShortcutEnabled) => void updateMachine({ globalShortcutEnabled })}
        />
        <TextFieldRow
          label={t("desktopSystems.shortcut.accelerator")}
          description={t("desktopSystems.shortcut.acceleratorDescription")}
          value={shortcutDraft}
          disabled={!machine.globalShortcutEnabled}
          onChange={setShortcutDraft}
          onBlur={() => void updateMachine({ globalShortcutAccelerator: shortcutDraft })}
        />
        <SettingsRow label={t("desktopSystems.shortcut.status")}>
          {shortcut
            ? t(`desktopSystems.shortcut.reasons.${shortcut.reason}`)
            : t("desktopSystems.status.checking")}
        </SettingsRow>
        <ToggleRow
          label="Start Orrbit with Windows"
          checked={machine.startWithWindows}
          onChange={(startWithWindows) => void updateMachine({ startWithWindows })}
        />
        <ToggleRow
          label="Start minimized"
          description="When Windows starts Orrbit, keep the main window in the notification area."
          checked={machine.startMinimized}
          disabled={!machine.startWithWindows}
          onChange={(startMinimized) => void updateMachine({ startMinimized })}
        />
        <SelectRow
          label="When closing the Orrbit window"
          value={machine.closeBehavior}
          options={[
            { value: "tray", label: "Minimize to system tray" },
            { value: "taskbar", label: "Minimize to taskbar" },
            { value: "quit", label: "Fully quit Orrbit" },
            { value: "ask", label: "Ask every time" },
          ]}
          onChange={(closeBehavior) =>
            void updateMachine({
              closeBehavior: closeBehavior as typeof machine.closeBehavior,
            })
          }
        />
        <ToggleRow
          label="Show unread badge on the taskbar"
          checked={notifications?.showTaskbarBadge ?? true}
          disabled={!notifications}
          onChange={(showTaskbarBadge) => void updateNotifications({ showTaskbarBadge })}
        />
        <ToggleRow
          label="Flash the taskbar for important notifications"
          checked={machine.flashTaskbar}
          onChange={(flashTaskbar) => void updateMachine({ flashTaskbar })}
        />
        <ToggleRow
          label="Enable Windows jump list"
          checked={machine.enableJumpList}
          onChange={(enableJumpList) => void updateMachine({ enableJumpList })}
        />
        <ToggleRow
          label="Show recent conversations in system menus"
          description="Conversation names may be visible outside Orrbit. Message contents are never shown."
          checked={machine.showRecentSystemConversations}
          onChange={(showRecentSystemConversations) =>
            void updateMachine({ showRecentSystemConversations })
          }
        />
        <SelectRow
          label="Windows notification privacy"
          value={machine.notificationPrivacy}
          options={[
            { value: "preview", label: "Sender and message preview" },
            { value: "sender", label: "Sender only" },
            { value: "generic", label: "Generic notification only" },
          ]}
          onChange={(notificationPrivacy) =>
            void updateMachine({
              notificationPrivacy: notificationPrivacy as typeof machine.notificationPrivacy,
            })
          }
        />
      </SettingsSection>

      <SettingsSection
        title="Pause notifications"
        description={
          paused
            ? "Desktop notifications and their sounds are paused. Messages still synchronize."
            : "Temporarily stop desktop notifications without disconnecting Orrbit."
        }
      >
        <SettingsRow label={paused ? "Notifications are paused" : "Pause for"}>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              variant="subtle"
              onClick={() => void updateMachine({ notificationPauseUntil: pauseUntil(15) })}
            >
              15 min
            </Button>
            <Button
              size="sm"
              variant="subtle"
              onClick={() => void updateMachine({ notificationPauseUntil: pauseUntil(60) })}
            >
              1 hour
            </Button>
            <Button
              size="sm"
              variant="subtle"
              onClick={() => void updateMachine({ notificationPauseUntil: pauseUntil(480) })}
            >
              8 hours
            </Button>
            <Button
              size="sm"
              variant="subtle"
              onClick={() => void updateMachine({ notificationPauseUntil: tomorrow.toISOString() })}
            >
              Until tomorrow
            </Button>
            <Button
              size="sm"
              variant="subtle"
              onClick={() => void updateMachine({ notificationPauseUntil: "indefinite" })}
            >
              Until resumed
            </Button>
            {paused && (
              <Button
                size="sm"
                onClick={() => void updateMachine({ notificationPauseUntil: null })}
              >
                Resume
              </Button>
            )}
          </div>
        </SettingsRow>
        <SettingsRow
          label="Tray explanation"
          description="Show the one-time explanation again the next time Orrbit closes to the tray."
        >
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void updateMachine({ trayExplanationShown: false })}
          >
            Reset explanation
          </Button>
        </SettingsRow>
      </SettingsSection>
    </div>
  );
}

export function SoundsSection() {
  const { t } = useTranslation();
  const machine = useSettingsStore((s) => s.machine);
  const updateMachine = useSettingsStore((s) => s.updateMachine);
  const saveState = useSettingsStore((s) => s.saveState);
  const setSettingsSection = useUiStore((s) => s.setSettingsSection);

  if (!machine) return null;

  return (
    <SettingsSection
      title={t("settings.nav.sounds", { defaultValue: "Sounds" })}
      description="Device-level sound mute and volume. Delivery rules live under Notifications."
      action={<SaveFeedback state={saveState} />}
    >
      <ToggleRow
        label="Master sound"
        description="When off, desktop notifications play silently on this device."
        checked={machine.masterSoundEnabled}
        onChange={(masterSoundEnabled) => void updateMachine({ masterSoundEnabled })}
      />
      <ComingLaterRow
        label="Message / mention sound split"
        reason="Per-event device tones are not wired yet; use Notifications for delivery rules."
      />
      <SliderRow
        label="Notification volume"
        value={machine.notificationVolume}
        min={0}
        max={1}
        step={0.05}
        formatValue={(value) => `${Math.round(value * 100)}%`}
        onChange={(notificationVolume) => void updateMachine({ notificationVolume })}
      />
      <SelectRow
        label="Sound preset"
        value={machine.soundPreset}
        options={[
          { value: "default", label: "Default" },
          { value: "soft", label: "Soft" },
          { value: "urgent", label: "Urgent" },
        ]}
        onChange={(soundPreset) => void updateMachine({ soundPreset })}
      />
      <SettingsRow label="Test sound">
        <Button
          size="sm"
          variant="subtle"
          onClick={() => playTestSound(machine.notificationVolume, machine.soundPreset)}
        >
          Play test
        </Button>
      </SettingsRow>
      <SectionNavLink
        label={t("settings.nav.notifications", { defaultValue: "Notifications" })}
        description="Canonical delivery preferences."
        onClick={() => setSettingsSection("application.notifications")}
      />
    </SettingsSection>
  );
}

export function DevicesSection() {
  const setSettingsSection = useUiStore((s) => s.setSettingsSection);
  return (
    <SettingsSection title="Devices" description="Signed-in devices are managed under Security.">
      <SectionNavLink
        label="Security and sessions"
        description="Rename, trust, or revoke devices."
        onClick={() => setSettingsSection("account.security")}
      />
    </SettingsSection>
  );
}

export function VoiceVideoSection() {
  const { t } = useTranslation();
  const machine = useSettingsStore((state) => state.machine);
  const updateMachine = useSettingsStore((state) => state.updateMachine);
  const saveState = useSettingsStore((state) => state.saveState);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [micLevel, setMicLevel] = useState(0);
  const [testingMic, setTestingMic] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const micTestCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const refresh = () => void navigator.mediaDevices.enumerateDevices().then(setDevices);
    refresh();
    navigator.mediaDevices.addEventListener("devicechange", refresh);
    return () => navigator.mediaDevices.removeEventListener("devicechange", refresh);
  }, []);

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = cameraStream;
    return () => cameraStream?.getTracks().forEach((track) => track.stop());
  }, [cameraStream]);

  useEffect(
    () => () => {
      micTestCleanupRef.current?.();
      micTestCleanupRef.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!machine || devices.length === 0) return;
    const patch: Partial<typeof machine> = {};
    const missing = (kind: MediaDeviceKind, id: string | null) => {
      const candidates = devices.filter((device) => device.kind === kind && device.deviceId);
      return Boolean(
        id && candidates.length > 0 && !candidates.some((device) => device.deviceId === id),
      );
    };
    if (missing("audioinput", machine.inputDeviceId)) patch.inputDeviceId = null;
    if (missing("audiooutput", machine.outputDeviceId)) patch.outputDeviceId = null;
    if (missing("videoinput", machine.videoDeviceId)) patch.videoDeviceId = null;
    if (Object.keys(patch).length > 0) void updateMachine(patch);
  }, [devices, machine, updateMachine]);

  if (!machine) return null;
  const shortcutConflict =
    machine.pushToTalk &&
    machine.pushToTalkAccelerator.trim().toLowerCase() ===
      machine.globalShortcutAccelerator.trim().toLowerCase();
  const options = (kind: MediaDeviceKind) => [
    { value: "", label: "System default" },
    ...devices
      .filter((device) => device.kind === kind)
      .map((device, index) => ({
        value: device.deviceId,
        label: device.label || `${kind} ${index + 1}`,
      })),
  ];

  const testMicrophone = async () => {
    if (testingMic) return;
    setMediaError(null);
    setTestingMic(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: machine.inputDeviceId ? { exact: machine.inputDeviceId } : undefined,
          echoCancellation: machine.echoCancellation,
          noiseSuppression: machine.noiseSuppression,
          autoGainControl: machine.autoGainControl,
        },
      });
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.frequencyBinCount);
      const started = Date.now();
      let timer = 0;
      const stop = () => {
        window.clearInterval(timer);
        stream.getTracks().forEach((track) => track.stop());
        void context.close();
        micTestCleanupRef.current = null;
      };
      micTestCleanupRef.current = stop;
      timer = window.setInterval(() => {
        analyser.getByteFrequencyData(samples);
        setMicLevel(Math.min(1, Math.max(...samples) / 180));
        if (Date.now() - started > 8_000) {
          stop();
          setMicLevel(0);
          setTestingMic(false);
        }
      }, 60);
    } catch (error) {
      setTestingMic(false);
      setMediaError(getUserFacingErrorMessage(error, "voice"));
    }
  };

  const testOutput = async () => {
    const context = new AudioContext();
    const withSink = context as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    if (machine.outputDeviceId && withSink.setSinkId)
      await withSink.setSinkId(machine.outputDeviceId);
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    gain.gain.value = machine.outputVolume * 0.15;
    oscillator.connect(gain).connect(context.destination);
    oscillator.frequency.value = 440;
    oscillator.start();
    oscillator.stop(context.currentTime + 0.45);
    oscillator.addEventListener("ended", () => void context.close(), { once: true });
  };

  const toggleCameraTest = async () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach((track) => track.stop());
      setCameraStream(null);
      return;
    }
    try {
      setCameraStream(
        await navigator.mediaDevices.getUserMedia({
          video: { deviceId: machine.videoDeviceId ? { exact: machine.videoDeviceId } : undefined },
        }),
      );
    } catch (error) {
      setMediaError(getUserFacingErrorMessage(error, "voice"));
    }
  };

  return (
    <SettingsSection
      title={t("settings.nav.voiceVideo", { defaultValue: "Voice and video" })}
      description="Device preferences and WebRTC processing. Tests capture media only while active."
      action={<SaveFeedback state={saveState} />}
    >
      <SelectRow
        label="Microphone"
        value={machine.inputDeviceId ?? ""}
        options={options("audioinput")}
        onChange={(inputDeviceId) => void updateMachine({ inputDeviceId: inputDeviceId || null })}
      />
      <SettingsRow label="Microphone test" description="Stops automatically after eight seconds.">
        <div className="flex w-full items-center gap-3">
          <Button
            size="sm"
            variant="subtle"
            onClick={() => void testMicrophone()}
            disabled={testingMic}
          >
            {testingMic ? "Listening…" : "Test"}
          </Button>
          <div
            className="h-2 flex-1 overflow-hidden rounded-full bg-border"
            role="meter"
            aria-label="Microphone input level"
            aria-valuenow={Math.round(micLevel * 100)}
          >
            <div
              className="h-full bg-brand transition-[width]"
              style={{ width: `${micLevel * 100}%` }}
            />
          </div>
        </div>
      </SettingsRow>
      <SliderRow
        label="Input volume"
        value={machine.inputVolume}
        min={0}
        max={1}
        step={0.05}
        formatValue={(value) => `${Math.round(value * 100)}%`}
        onChange={(inputVolume) => void updateMachine({ inputVolume })}
      />
      <SelectRow
        label="Speaker"
        value={machine.outputDeviceId ?? ""}
        options={options("audiooutput")}
        onChange={(outputDeviceId) =>
          void updateMachine({ outputDeviceId: outputDeviceId || null })
        }
      />
      <SliderRow
        label="Output volume"
        value={machine.outputVolume}
        min={0}
        max={1}
        step={0.05}
        formatValue={(value) => `${Math.round(value * 100)}%`}
        onChange={(outputVolume) => void updateMachine({ outputVolume })}
      />
      <SettingsRow label="Output test">
        <Button size="sm" variant="subtle" onClick={() => void testOutput()}>
          Play tone
        </Button>
      </SettingsRow>
      <SelectRow
        label="Camera"
        value={machine.videoDeviceId ?? ""}
        options={options("videoinput")}
        onChange={(videoDeviceId) => void updateMachine({ videoDeviceId: videoDeviceId || null })}
      />
      <SettingsRow label="Camera preview">
        <div className="flex items-center gap-3">
          {cameraStream && (
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className="h-20 w-32 -scale-x-100 rounded-md bg-black object-cover"
            />
          )}
          <Button size="sm" variant="subtle" onClick={() => void toggleCameraTest()}>
            {cameraStream ? "Stop" : "Preview"}
          </Button>
        </div>
      </SettingsRow>
      <SelectRow
        label="Camera quality"
        value={machine.videoQuality}
        options={[
          { value: "data-saver", label: "Data saver (360p)" },
          { value: "auto", label: "Automatic" },
          { value: "720p", label: "Standard (720p)" },
          { value: "1080p", label: "High quality (1080p)" },
        ]}
        onChange={(videoQuality) =>
          void updateMachine({ videoQuality: videoQuality as typeof machine.videoQuality })
        }
      />
      <SelectRow
        label="Screen-share quality"
        value={machine.screenShareQuality}
        options={[
          { value: "smooth", label: "Smooth" },
          { value: "balanced", label: "Balanced" },
          { value: "text", label: "Readable text" },
          { value: "high", label: "High quality" },
        ]}
        onChange={(screenShareQuality) =>
          void updateMachine({
            screenShareQuality: screenShareQuality as typeof machine.screenShareQuality,
          })
        }
      />
      <ToggleRow
        label="Echo cancellation"
        checked={machine.echoCancellation}
        onChange={(echoCancellation) => void updateMachine({ echoCancellation })}
      />
      <ToggleRow
        label="Noise suppression"
        checked={machine.noiseSuppression}
        onChange={(noiseSuppression) => void updateMachine({ noiseSuppression })}
      />
      <ToggleRow
        label="Automatic gain control"
        checked={machine.autoGainControl}
        onChange={(autoGainControl) => void updateMachine({ autoGainControl })}
      />
      <ToggleRow
        label="Voice activity detection"
        checked={machine.voiceActivityDetection}
        onChange={(voiceActivityDetection) => void updateMachine({ voiceActivityDetection })}
      />
      <ToggleRow
        label="Automatic sensitivity"
        checked={machine.automaticSensitivity}
        onChange={(automaticSensitivity) => void updateMachine({ automaticSensitivity })}
      />
      <SliderRow
        label="Voice sensitivity"
        disabled={machine.automaticSensitivity}
        value={machine.voiceActivitySensitivity}
        min={0}
        max={1}
        step={0.05}
        formatValue={(value) => `${Math.round(value * 100)}%`}
        onChange={(voiceActivitySensitivity) => void updateMachine({ voiceActivitySensitivity })}
      />
      <ToggleRow
        label="Push to talk"
        description="Hold the configured key while Orrbit is focused."
        checked={machine.pushToTalk}
        onChange={(pushToTalk) => void updateMachine({ pushToTalk })}
      />
      <TextFieldRow
        label="Push-to-talk key"
        value={machine.pushToTalkAccelerator}
        disabled={!machine.pushToTalk}
        onChange={(pushToTalkAccelerator) => void updateMachine({ pushToTalkAccelerator })}
      />
      <SliderRow
        label="Release delay"
        disabled={!machine.pushToTalk}
        value={machine.pushToTalkReleaseDelayMs}
        min={0}
        max={2_000}
        step={20}
        formatValue={(value) => `${value} ms`}
        onChange={(pushToTalkReleaseDelayMs) => void updateMachine({ pushToTalkReleaseDelayMs })}
      />
      {shortcutConflict && (
        <p role="alert" className="px-4 text-xs text-danger-fg">
          Push-to-talk must not use the same shortcut as the global Orrbit shortcut.
        </p>
      )}
      {mediaError && (
        <p role="alert" className="px-4 pb-4 text-xs text-danger-fg">
          {mediaError}
        </p>
      )}
      <p className="px-4 pb-4 text-[11px] leading-5 text-content-faint">
        Voice and video are encrypted in transit and routed through the Orrbit media server.
        End-to-end encryption and recording are not enabled.
      </p>
    </SettingsSection>
  );
}

export function TextMediaSection() {
  const { t } = useTranslation();
  const textMedia = useSettingsStore((s) => s.preferenceDocument.textMedia);
  const updatePreferenceSection = useSettingsStore((s) => s.updatePreferenceSection);
  const saveState = useSettingsStore((s) => s.saveState);

  return (
    <SettingsSection
      title={t("settings.nav.textMedia", { defaultValue: "Text and media" })}
      description="How messages, links, and media are displayed."
      action={<SaveFeedback state={saveState} />}
    >
      <ToggleRow
        label="Message preview"
        checked={textMedia.messagePreview}
        onChange={(messagePreview) => void updatePreferenceSection("textMedia", { messagePreview })}
      />
      <ToggleRow
        label="Markdown rendering"
        checked={textMedia.markdownRendering}
        onChange={(markdownRendering) =>
          void updatePreferenceSection("textMedia", { markdownRendering })
        }
      />
      <ToggleRow
        label="Link previews"
        checked={textMedia.linkPreviews}
        onChange={(linkPreviews) => void updatePreferenceSection("textMedia", { linkPreviews })}
      />
      <ToggleRow
        label="Embedded media"
        checked={textMedia.embeddedMedia}
        onChange={(embeddedMedia) => void updatePreferenceSection("textMedia", { embeddedMedia })}
      />
      <ToggleRow
        label="GIF autoplay"
        checked={textMedia.gifAutoplay}
        onChange={(gifAutoplay) => void updatePreferenceSection("textMedia", { gifAutoplay })}
      />
      <ToggleRow
        label="Video autoplay"
        checked={textMedia.videoAutoplay}
        onChange={(videoAutoplay) => void updatePreferenceSection("textMedia", { videoAutoplay })}
      />
      <ToggleRow
        label="Image compression"
        checked={textMedia.imageCompression}
        onChange={(imageCompression) =>
          void updatePreferenceSection("textMedia", { imageCompression })
        }
      />
      <SelectRow
        label="Upload quality"
        value={textMedia.uploadQuality}
        options={[
          { value: "original", label: "Original" },
          { value: "balanced", label: "Balanced" },
          { value: "compact", label: "Compact" },
        ]}
        onChange={(uploadQuality) =>
          void updatePreferenceSection("textMedia", {
            uploadQuality: uploadQuality as typeof textMedia.uploadQuality,
          })
        }
      />
      <SelectRow
        label="Emoji display"
        value={textMedia.emojiDisplay}
        options={[
          { value: "native", label: "Native" },
          { value: "system", label: "System" },
        ]}
        onChange={(emojiDisplay) =>
          void updatePreferenceSection("textMedia", {
            emojiDisplay: emojiDisplay as typeof textMedia.emojiDisplay,
          })
        }
      />
      <ToggleRow
        label="Animated emoji"
        checked={textMedia.animatedEmoji}
        onChange={(animatedEmoji) => void updatePreferenceSection("textMedia", { animatedEmoji })}
      />
      <ToggleRow
        label="Spellcheck"
        checked={textMedia.spellcheck}
        onChange={(spellcheck) => void updatePreferenceSection("textMedia", { spellcheck })}
      />
      <ToggleRow
        label="Confirm before delete"
        checked={textMedia.confirmBeforeDelete}
        onChange={(confirmBeforeDelete) =>
          void updatePreferenceSection("textMedia", { confirmBeforeDelete })
        }
      />
      <DataSaverSettingsBlock />
    </SettingsSection>
  );
}

export function PerformanceDataSection() {
  const { t } = useTranslation();
  const machine = useSettingsStore((s) => s.machine);
  const updateMachine = useSettingsStore((s) => s.updateMachine);
  const saveState = useSettingsStore((s) => s.saveState);
  const policy = useAppActivityStore((s) => s.policy);
  if (!machine) return null;

  return (
    <SettingsSection
      title={t("desktopSystems.performance.title")}
      description={t("desktopSystems.performance.description")}
      action={<SaveFeedback state={saveState} />}
    >
      <SettingsRow label={t("desktopSystems.performance.currentPolicy")}>
        {policy.reasonCodes.length
          ? policy.reasonCodes.join(", ")
          : t("desktopSystems.status.active")}
      </SettingsRow>
      <ToggleRow
        label={t("desktopSystems.performance.adapt")}
        checked={machine.adaptiveResourceUsage}
        onChange={(adaptiveResourceUsage) => void updateMachine({ adaptiveResourceUsage })}
      />
      <ToggleRow
        label={t("desktopSystems.performance.reduceData")}
        checked={machine.reduceDataOnLimitedConnections}
        onChange={(reduceDataOnLimitedConnections) =>
          void updateMachine({ reduceDataOnLimitedConnections })
        }
      />
      <ToggleRow
        label={t("desktopSystems.performance.pauseAnimated")}
        checked={machine.pauseAnimatedMediaInBackground}
        onChange={(pauseAnimatedMediaInBackground) =>
          void updateMachine({ pauseAnimatedMediaInBackground })
        }
      />
      <ToggleRow
        label={t("desktopSystems.performance.reduceBatteryAnimations")}
        checked={machine.reduceAnimationsOnBattery}
        onChange={(reduceAnimationsOnBattery) => void updateMachine({ reduceAnimationsOnBattery })}
      />
      <ToggleRow
        label={t("desktopSystems.performance.downloadImages")}
        checked={machine.autoDownloadImages}
        onChange={(autoDownloadImages) => void updateMachine({ autoDownloadImages })}
      />
      <ToggleRow
        label={t("desktopSystems.performance.downloadVideos")}
        checked={machine.autoDownloadVideos}
        onChange={(autoDownloadVideos) => void updateMachine({ autoDownloadVideos })}
      />
      <ToggleRow
        label={t("desktopSystems.performance.downloadFiles")}
        checked={machine.autoDownloadFiles}
        onChange={(autoDownloadFiles) => void updateMachine({ autoDownloadFiles })}
      />
      <SliderRow
        label={t("desktopSystems.performance.maximumDownload")}
        value={machine.maximumAutomaticDownloadBytes / (1024 * 1024)}
        min={1}
        max={1024}
        step={1}
        formatValue={(value) => `${Math.round(value)} MB`}
        onChange={(value) =>
          void updateMachine({ maximumAutomaticDownloadBytes: value * 1024 * 1024 })
        }
      />
      <SectionNavLink
        label={t("settings.nav.diagnostics")}
        description={t("desktopSystems.performance.cacheLink")}
        onClick={() => useUiStore.getState().setSettingsSection("management.diagnostics")}
      />
    </SettingsSection>
  );
}

function DataSaverSettingsBlock() {
  const { t } = useTranslation();
  const { prefs, save } = useDataSaver();
  const [local, setLocal] = useState(prefs);

  useEffect(() => {
    setLocal(prefs);
  }, [prefs]);

  return (
    <div className="mt-4 space-y-2 border-t border-border pt-4">
      <p className="text-xs font-semibold text-content">
        {t("settings.dataSaver.title", { defaultValue: "Data saver" })}
      </p>
      <SelectRow
        label={t("settings.dataSaver.mode", { defaultValue: "Mode" })}
        value={local.mode}
        options={[
          { value: "off", label: t("settings.dataSaver.off", { defaultValue: "Off" }) },
          {
            value: "automatic",
            label: t("settings.dataSaver.automatic", { defaultValue: "Automatic" }),
          },
          {
            value: "always",
            label: t("settings.dataSaver.always", { defaultValue: "Always on" }),
          },
        ]}
        onChange={(mode) => {
          const next = { ...local, mode: mode as typeof local.mode };
          setLocal(next);
          void save(next);
        }}
      />
      <ToggleRow
        label={t("settings.dataSaver.confirmLarge", { defaultValue: "Confirm large downloads" })}
        checked={local.confirmLargeDownloads}
        onChange={(confirmLargeDownloads) => {
          const next = { ...local, confirmLargeDownloads };
          setLocal(next);
          void save(next);
        }}
      />
      <ToggleRow
        label={t("settings.dataSaver.documentPreviews", { defaultValue: "Show document previews" })}
        checked={local.showDocumentPreviews}
        onChange={(showDocumentPreviews) => {
          const next = { ...local, showDocumentPreviews };
          setLocal(next);
          void save(next);
        }}
      />
      <ToggleRow
        label={t("settings.dataSaver.preload", { defaultValue: "Preload media" })}
        checked={local.preloadMedia}
        onChange={(preloadMedia) => {
          const next = { ...local, preloadMedia };
          setLocal(next);
          void save(next);
        }}
      />
      <ToggleRow
        label={t("settings.dataSaver.autoplayVideos", { defaultValue: "Autoplay videos" })}
        checked={local.autoplayVideos}
        onChange={(autoplayVideos) => {
          const next = { ...local, autoplayVideos };
          setLocal(next);
          void save(next);
        }}
      />
    </div>
  );
}

export function AdvancedSection() {
  const { t } = useTranslation();
  const machine = useSettingsStore((s) => s.machine);
  const updateMachine = useSettingsStore((s) => s.updateMachine);
  const resetMachine = useSettingsStore((s) => s.resetMachine);
  const saveState = useSettingsStore((s) => s.saveState);
  const [devMessage, setDevMessage] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [metadata, setMetadata] = useState<{
    version: string;
    electronVersion: string;
    platform: string;
  } | null>(null);

  useEffect(() => {
    void window.orrbit.app.metadata().then((meta) => {
      setMetadata({
        version: meta.version,
        electronVersion: meta.electronVersion,
        platform: meta.platform,
      });
    });
  }, []);

  if (!machine) return null;

  const openDevTools = async () => {
    const result = await window.orrbit.developer.openDevTools();
    setDevMessage(
      result.ok ? t("settings.advanced.devToolsOpened") : t("settings.advanced.devToolsBlocked"),
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <SettingsSection
        title={t("settings.nav.advanced", { defaultValue: "Advanced" })}
        description={t("settings.advanced.description")}
        action={<SaveFeedback state={saveState} />}
      >
        <ToggleRow
          label={t("settings.advanced.developerMode")}
          description={t("settings.advanced.developerModeWarning")}
          checked={machine.developerMode}
          onChange={(developerMode) => {
            void updateMachine({ developerMode });
            if (!developerMode) void window.orrbit.developer.closeDevTools();
          }}
        />
        <SettingsRow
          label={t("settings.advanced.devTools")}
          description={t("settings.advanced.devToolsHint")}
        >
          <div className="flex flex-col items-end gap-1">
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                size="sm"
                variant="subtle"
                disabled={!machine.developerMode}
                onClick={() => void openDevTools()}
              >
                {t("settings.advanced.openDevTools")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={!machine.developerMode}
                onClick={() => void window.orrbit.developer.reload()}
              >
                {t("settings.advanced.reloadApp")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={!machine.developerMode}
                onClick={() => void window.orrbit.developer.openLogsFolder()}
              >
                {t("settings.advanced.openLogs")}
              </Button>
            </div>
            {devMessage && <span className="text-xs text-content-muted">{devMessage}</span>}
          </div>
        </SettingsRow>
        {metadata && (
          <SettingsRow label={t("settings.advanced.debugInfo")}>
            <div className="text-right text-xs text-content-muted">
              <p>{t("settings.advanced.appVersion", { version: metadata.version })}</p>
              <p>
                {t("settings.advanced.electronVersion", {
                  version: metadata.electronVersion,
                })}
              </p>
              <p>{metadata.platform}</p>
            </div>
          </SettingsRow>
        )}
        {machine.developerMode && (
          <SettingsRow label={t("settings.advanced.backendTarget")} description={config.apiUrl}>
            <span className="text-xs text-content-muted">
              {config.backend === "raspberry"
                ? t("settings.advanced.backendRaspberry")
                : t("settings.advanced.backendLocal")}
            </span>
          </SettingsRow>
        )}
        <ToggleRow
          label={t("settings.advanced.hardwareAcceleration")}
          description="Applies on next Orrbit restart (Chromium requires startup timing)."
          checked={machine.hardwareAcceleration}
          onChange={(hardwareAcceleration) => void updateMachine({ hardwareAcceleration })}
        />
        <SectionNavLink
          label={t("settings.nav.diagnostics", { defaultValue: "Diagnostics" })}
          description="Connection status and clear cache live on the Diagnostics page."
          onClick={() => useUiStore.getState().setSettingsSection("management.diagnostics")}
        />
        <SettingsRow
          label={t("settings.advanced.resetMachine")}
          description={t("settings.advanced.resetMachineHint")}
        >
          <Button size="sm" variant="danger" onClick={() => setResetOpen(true)}>
            {t("settings.advanced.reset")}
          </Button>
        </SettingsRow>
      </SettingsSection>

      <ConfirmDialog
        open={resetOpen}
        title={t("settings.advanced.resetMachine")}
        description={t("settings.advanced.resetMachineConfirm")}
        confirmLabel={t("settings.advanced.reset")}
        destructive
        onCancel={() => setResetOpen(false)}
        onConfirm={() => {
          void resetMachine();
          setResetOpen(false);
        }}
      />
    </div>
  );
}
