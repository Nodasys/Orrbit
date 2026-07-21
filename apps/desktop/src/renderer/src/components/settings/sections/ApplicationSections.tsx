import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { playTestSound } from "../../../lib/sound.js";
import { config } from "../../../lib/config.js";
import { useDataSaver } from "../../../hooks/useDataSaver.js";
import { useSettingsStore } from "../../../store/settings.js";
import { Button } from "../../ui/Button.js";
import { LanguageSelect } from "../LanguageSelect.js";
import {
  ConfirmDialog,
  DeviceCard,
  SaveFeedback,
  SelectRow,
  SettingsRow,
  SettingsSection,
  SliderRow,
  ToggleRow,
} from "../SettingsControls.js";
import { ThemePicker } from "../ThemePicker.js";
import { SAFE_ACCENT_OPTIONS } from "../../../lib/themes.js";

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
          { value: "comfortable", label: t("settings.appearance.densityComfortable", { defaultValue: "Comfortable" }) },
          { value: "compact", label: t("settings.appearance.densityCompact", { defaultValue: "Compact" }) },
        ]}
        onChange={(messageDensity) =>
          void updateMachine({ messageDensity: messageDensity as typeof machine.messageDensity })
        }
      />
      <SelectRow
        label={t("settings.appearance.borderIntensity", { defaultValue: "Border intensity" })}
        value={machine.borderIntensity}
        options={[
          { value: "subtle", label: t("settings.appearance.borderSubtle", { defaultValue: "Subtle" }) },
          { value: "normal", label: t("settings.appearance.borderNormal", { defaultValue: "Normal" }) },
          { value: "strong", label: t("settings.appearance.borderStrong", { defaultValue: "Strong" }) },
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
        max={1.25}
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
        label={t("settings.appearance.reducedTransparency", { defaultValue: "Reduced transparency" })}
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
      description="Visual and motion settings to improve readability."
      action={<SaveFeedback state={saveState} />}
    >
      <ToggleRow
        label={t("settings.reducedMotion", { defaultValue: "Reduce motion" })}
        checked={machine.reducedMotion}
        onChange={(reducedMotion) => void updateMachine({ reducedMotion })}
      />
      <ToggleRow
        label={t("settings.highContrast", { defaultValue: "High contrast" })}
        checked={machine.highContrast}
        onChange={(highContrast) => void updateMachine({ highContrast })}
      />
      <ToggleRow
        label="Strong focus indicators"
        checked={machine.focusIndicators}
        onChange={(focusIndicators) => void updateMachine({ focusIndicators })}
      />
      <ToggleRow
        label="Dyslexia-friendly font"
        checked={machine.dyslexiaFont}
        onChange={(dyslexiaFont) => void updateMachine({ dyslexiaFont })}
      />
      <ToggleRow
        label="Disable animations"
        checked={machine.disableAnimations}
        onChange={(disableAnimations) => void updateMachine({ disableAnimations })}
      />
      <SelectRow
        label="Color blind filter"
        value={machine.colorBlindFilter}
        options={[
          { value: "none", label: "None" },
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
        label="Captions"
        checked={machine.captionsEnabled}
        onChange={(captionsEnabled) => void updateMachine({ captionsEnabled })}
      />
      <ToggleRow
        label="Autoplay media"
        checked={machine.autoplayMedia}
        onChange={(autoplayMedia) => void updateMachine({ autoplayMedia })}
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
      description="Choose how and when Orrbit alerts you."
      action={<SaveFeedback state={saveState} />}
    >
      <ToggleRow
        label="Desktop notifications"
        checked={notifications.desktop}
        onChange={(desktop) => void updateNotifications({ desktop })}
      />
      <ToggleRow
        label="Notification sounds"
        checked={notifications.sounds}
        onChange={(sounds) => void updateNotifications({ sounds })}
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
        onChange={(followedConversations) =>
          void updateNotifications({ followedConversations })
        }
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

export function SoundsSection() {
  const { t } = useTranslation();
  const machine = useSettingsStore((s) => s.machine);
  const updateMachine = useSettingsStore((s) => s.updateMachine);
  const saveState = useSettingsStore((s) => s.saveState);

  if (!machine) return null;

  return (
    <SettingsSection
      title={t("settings.nav.sounds", { defaultValue: "Sounds" })}
      description="Notification sounds and volume on this device."
      action={<SaveFeedback state={saveState} />}
    >
      <ToggleRow
        label="Master sound"
        checked={machine.masterSoundEnabled}
        onChange={(masterSoundEnabled) => void updateMachine({ masterSoundEnabled })}
      />
      <ToggleRow
        label="Message sounds"
        checked={machine.messageSoundEnabled}
        onChange={(messageSoundEnabled) => void updateMachine({ messageSoundEnabled })}
      />
      <ToggleRow
        label="Mention sounds"
        checked={machine.mentionSoundEnabled}
        onChange={(mentionSoundEnabled) => void updateMachine({ mentionSoundEnabled })}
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
      <SliderRow
        label="Output volume"
        value={machine.outputVolume}
        min={0}
        max={1}
        step={0.05}
        formatValue={(value) => `${Math.round(value * 100)}%`}
        onChange={(outputVolume) => void updateMachine({ outputVolume })}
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
          onClick={() =>
            playTestSound(machine.notificationVolume, machine.soundPreset)
          }
        >
          Play test
        </Button>
      </SettingsRow>
    </SettingsSection>
  );
}

export function DevicesSection() {
  const { t } = useTranslation();
  const sessions = useSettingsStore((s) => s.sessions);
  const refreshSessions = useSettingsStore((s) => s.refreshSessions);

  useEffect(() => {
    void refreshSessions();
  }, [refreshSessions]);

  return (
    <SettingsSection
      title={t("settings.nav.devices", { defaultValue: "Devices" })}
      description="Browsers and platforms where you are signed in."
      action={
        <Button size="sm" variant="subtle" onClick={() => void refreshSessions()}>
          Refresh
        </Button>
      }
    >
      {sessions.length === 0 ? (
        <p className="px-4 py-4 text-sm text-content-muted">No devices found.</p>
      ) : (
        sessions.map((session) => (
          <DeviceCard
            key={session.id}
            title={session.name}
            subtitle={session.platform ?? "Unknown platform"}
            meta={session.userAgent ?? undefined}
            trusted={session.trusted}
          />
        ))
      )}
    </SettingsSection>
  );
}

function MicLevelMeter({ deviceId }: { deviceId: string | null }) {
  const [level, setLevel] = useState(0);
  const [active, setActive] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const start = async () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: deviceId ? { deviceId: { exact: deviceId } } : true,
      });
      streamRef.current = stream;
      const context = new AudioContext();
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      setActive(true);

      const tick = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((sum, value) => sum + value, 0) / data.length;
        setLevel(Math.min(100, Math.round((avg / 255) * 100)));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      setActive(false);
      setLevel(0);
    }
  };

  const stop = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setActive(false);
    setLevel(0);
  };

  return (
    <div className="flex w-full flex-col gap-2">
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-border"
        role="meter"
        aria-valuenow={level}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Microphone input level"
      >
        <div
          className="h-full rounded-full bg-brand transition-[width] duration-75"
          style={{ width: `${level}%` }}
        />
      </div>
      <Button size="sm" variant="subtle" onClick={() => (active ? stop() : void start())}>
        {active ? "Stop mic test" : "Test microphone"}
      </Button>
    </div>
  );
}

export function VoiceVideoSection() {
  const { t } = useTranslation();
  const machine = useSettingsStore((s) => s.machine);
  const devices = useSettingsStore((s) => s.devices);
  const updateMachine = useSettingsStore((s) => s.updateMachine);
  const enumerateDevices = useSettingsStore((s) => s.enumerateDevices);
  const saveState = useSettingsStore((s) => s.saveState);

  useEffect(() => {
    void enumerateDevices();
  }, [enumerateDevices]);

  if (!machine) return null;

  const deviceOptions = (
    list: MediaDeviceInfo[],
    noneLabel = "System default",
  ) => [
    { value: "", label: noneLabel },
    ...list.map((device) => ({
      value: device.deviceId,
      label: device.label || `${device.kind} (${device.deviceId.slice(0, 8)})`,
    })),
  ];

  return (
    <SettingsSection
      title={t("settings.nav.voiceVideo", { defaultValue: "Voice and video" })}
      description="Microphone, speaker, and camera settings."
      action={<SaveFeedback state={saveState} />}
    >
      <SelectRow
        label="Microphone"
        value={machine.inputDeviceId ?? ""}
        options={deviceOptions(devices.audioInputs)}
        onChange={(inputDeviceId) =>
          void updateMachine({ inputDeviceId: inputDeviceId || null })
        }
      />
      <SettingsRow label="Microphone level">
        <MicLevelMeter deviceId={machine.inputDeviceId} />
      </SettingsRow>
      <SelectRow
        label="Speaker"
        value={machine.outputDeviceId ?? ""}
        options={deviceOptions(devices.audioOutputs)}
        onChange={(outputDeviceId) =>
          void updateMachine({ outputDeviceId: outputDeviceId || null })
        }
      />
      <SelectRow
        label="Camera"
        value={machine.videoDeviceId ?? ""}
        options={deviceOptions(devices.videoInputs)}
        onChange={(videoDeviceId) =>
          void updateMachine({ videoDeviceId: videoDeviceId || null })
        }
      />
      <SliderRow
        label="Input volume"
        value={machine.inputVolume}
        min={0}
        max={1}
        step={0.05}
        formatValue={(value) => `${Math.round(value * 100)}%`}
        onChange={(inputVolume) => void updateMachine({ inputVolume })}
      />
      <ToggleRow
        label="Noise suppression"
        checked={machine.noiseSuppression}
        onChange={(noiseSuppression) => void updateMachine({ noiseSuppression })}
      />
      <ToggleRow
        label="Echo cancellation"
        checked={machine.echoCancellation}
        onChange={(echoCancellation) => void updateMachine({ echoCancellation })}
      />
      <ToggleRow
        label="Automatic gain control"
        checked={machine.autoGainControl}
        onChange={(autoGainControl) => void updateMachine({ autoGainControl })}
      />
      <ToggleRow
        label="Push to talk"
        checked={machine.pushToTalk}
        onChange={(pushToTalk) => void updateMachine({ pushToTalk })}
      />
      <ToggleRow
        label="Voice activity detection"
        checked={machine.voiceActivityDetection}
        onChange={(voiceActivityDetection) => void updateMachine({ voiceActivityDetection })}
      />
      <ToggleRow
        label="Background blur"
        checked={machine.backgroundBlur}
        onChange={(backgroundBlur) => void updateMachine({ backgroundBlur })}
      />
      <SelectRow
        label="Video quality"
        value={machine.videoQuality}
        options={[
          { value: "auto", label: "Auto" },
          { value: "720p", label: "720p" },
          { value: "1080p", label: "1080p" },
        ]}
        onChange={(videoQuality) =>
          void updateMachine({ videoQuality: videoQuality as typeof machine.videoQuality })
        }
      />
      <div className="border-t border-border px-4 py-3">
        <Button size="sm" variant="subtle" onClick={() => void enumerateDevices()}>
          Refresh devices
        </Button>
      </div>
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
        onChange={(messagePreview) =>
          void updatePreferenceSection("textMedia", { messagePreview })
        }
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
        onChange={(linkPreviews) =>
          void updatePreferenceSection("textMedia", { linkPreviews })
        }
      />
      <ToggleRow
        label="Embedded media"
        checked={textMedia.embeddedMedia}
        onChange={(embeddedMedia) =>
          void updatePreferenceSection("textMedia", { embeddedMedia })
        }
      />
      <ToggleRow
        label="GIF autoplay"
        checked={textMedia.gifAutoplay}
        onChange={(gifAutoplay) =>
          void updatePreferenceSection("textMedia", { gifAutoplay })
        }
      />
      <ToggleRow
        label="Video autoplay"
        checked={textMedia.videoAutoplay}
        onChange={(videoAutoplay) =>
          void updatePreferenceSection("textMedia", { videoAutoplay })
        }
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
        onChange={(animatedEmoji) =>
          void updatePreferenceSection("textMedia", { animatedEmoji })
        }
      />
      <ToggleRow
        label="Spellcheck"
        checked={textMedia.spellcheck}
        onChange={(spellcheck) =>
          void updatePreferenceSection("textMedia", { spellcheck })
        }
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
  const apiState = useSettingsStore((s) => s.apiState);
  const socketState = useSettingsStore((s) => s.socketState);
  const saveState = useSettingsStore((s) => s.saveState);
  const [cacheMessage, setCacheMessage] = useState<string | null>(null);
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

  const clearCache = async () => {
    try {
      await window.orrbit.app.clearCache();
      setCacheMessage(t("settings.advanced.cacheCleared"));
    } catch {
      setCacheMessage(t("settings.advanced.cacheFailed"));
    }
  };

  const openDevTools = async () => {
    const result = await window.orrbit.developer.openDevTools();
    setDevMessage(
      result.ok
        ? t("settings.advanced.devToolsOpened")
        : t("settings.advanced.devToolsBlocked"),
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
            {devMessage && (
              <span className="text-xs text-content-muted">{devMessage}</span>
            )}
          </div>
        </SettingsRow>
        {metadata && (
          <SettingsRow label={t("settings.advanced.debugInfo")}>
            <div className="text-right text-xs text-content-muted">
              <p>
                {t("settings.advanced.appVersion", { version: metadata.version })}
              </p>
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
          <SettingsRow
            label={t("settings.advanced.backendTarget")}
            description={config.apiUrl}
          >
            <span className="text-xs text-content-muted">
              {config.backend === "raspberry"
                ? t("settings.advanced.backendRaspberry")
                : t("settings.advanced.backendLocal")}
            </span>
          </SettingsRow>
        )}
        <ToggleRow
          label={t("settings.advanced.hardwareAcceleration")}
          checked={machine.hardwareAcceleration}
          onChange={(hardwareAcceleration) => void updateMachine({ hardwareAcceleration })}
        />
        <SettingsRow label={t("settings.connection", { defaultValue: "Connection" })}>
          <div className="text-right text-xs text-content-muted">
            <p>
              {apiState === "offline"
                ? t("settings.apiOffline", { defaultValue: "API offline" })
                : t("settings.apiOnline", { defaultValue: "API online" })}
            </p>
            <p>
              {t("settings.socket", { defaultValue: "Real-time" })}: {socketState}
            </p>
          </div>
        </SettingsRow>
        <SettingsRow
          label={t("settings.advanced.clearCache")}
          description={t("settings.advanced.clearCacheHint")}
        >
          <div className="flex items-center gap-2">
            <Button size="sm" variant="subtle" onClick={() => void clearCache()}>
              {t("settings.advanced.clearCache")}
            </Button>
            {cacheMessage && (
              <span className="text-xs text-content-muted">{cacheMessage}</span>
            )}
          </div>
        </SettingsRow>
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
