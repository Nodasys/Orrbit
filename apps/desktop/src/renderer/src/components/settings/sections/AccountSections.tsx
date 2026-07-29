import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { useTranslation } from "react-i18next";
import {
  LIMITS,
  SECURITY_LABELS,
  decodeProfileBanner,
  encodeProfileBanner,
  PROFILE_GRADIENTS,
  type CryptographicDeviceDirectoryDTO,
} from "@orrbit/shared";
import { useAuthStore } from "../../../store/auth.js";
import { useSettingsStore } from "../../../store/settings.js";
import { useUiStore } from "../../../store/ui.js";
import { api } from "../../../lib/api.js";
import { cn } from "../../../lib/cn.js";
import { Avatar } from "../../ui/Avatar.js";
import { Button } from "../../ui/Button.js";
import { AvatarUploader } from "../AvatarUploader.js";
import { PasswordStrengthField } from "../PasswordStrengthField.js";
import { UsernameField } from "../UsernameField.js";
import { ProfileBanner } from "../../profile/ProfileBanner.js";
import {
  ComingLaterRow,
  ConfirmDialog,
  DangerZone,
  DeviceCard,
  SaveFeedback,
  SectionNavLink,
  SettingsRow,
  SettingsSection,
  TextFieldRow,
  ToggleRow,
  SelectRow,
} from "../SettingsControls.js";
import {
  featureReason,
  isFeatureEnabled,
} from "../../../lib/feature-flags.js";

export function MyAccountSection() {
  const { t, i18n } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const profile = useSettingsStore((s) => s.profile);
  const saveState = useSettingsStore((s) => s.saveState);
  const [copied, setCopied] = useState(false);

  if (!user) return null;

  const copyId = async () => {
    await navigator.clipboard.writeText(user.id);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <SettingsSection
      title={t("settings.nav.myAccount")}
      description={t("settings.accountDescription")}
      action={<SaveFeedback state={saveState} />}
    >
      <div className="flex items-center gap-4 border-b border-border px-4 py-4">
        <Avatar
          name={user.displayName}
          avatarUrl={user.avatarUrl}
          size={56}
        />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-content">
            {user.displayName}
          </p>
          <p className="truncate text-xs text-content-muted">{user.email}</p>
          {profile?.customStatus && (
            <p className="mt-1 truncate text-xs text-content-faint">
              {profile.customStatus}
            </p>
          )}
        </div>
      </div>
      <SettingsRow label={t("settings.memberSince")}>
        <span className="text-sm text-content">
          {new Date(user.createdAt).toLocaleDateString(i18n.language)}
        </span>
      </SettingsRow>
      <SettingsRow
        label={t("settings.userId")}
        description={t("settings.userIdHint")}
      >
        <div className="flex items-center gap-2">
          <code className="truncate text-xs text-content-faint">{user.id}</code>
          <Button size="sm" variant="subtle" onClick={() => void copyId()}>
            {copied ? t("common.copied") : t("common.copy")}
          </Button>
        </div>
      </SettingsRow>
    </SettingsSection>
  );
}

export function ProfileSection() {
  const { t } = useTranslation();
  const profile = useSettingsStore((s) => s.profile);
  const updateProfile = useSettingsStore((s) => s.updateProfile);
  const uploadAvatar = useSettingsStore((s) => s.uploadAvatar);
  const removeAvatar = useSettingsStore((s) => s.removeAvatar);
  const avatarUploading = useSettingsStore((s) => s.avatarUploading);
  const avatarError = useSettingsStore((s) => s.avatarError);
  const saveState = useSettingsStore((s) => s.saveState);
  const loading = useSettingsStore((s) => s.loading);
  const setSettingsSection = useUiStore((s) => s.setSettingsSection);

  const [displayName, setDisplayName] = useState(profile?.displayName ?? "");
  const [biography, setBiography] = useState(profile?.biography ?? "");
  const [customStatus, setCustomStatus] = useState(profile?.customStatus ?? "");
  const [websiteUrl, setWebsiteUrl] = useState(profile?.websiteUrl ?? "");
  const [location, setLocation] = useState(profile?.location ?? "");
  const [bannerKind, setBannerKind] = useState<"none" | "color" | "gradient" | "image">("none");
  const [bannerValue, setBannerValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    setDisplayName(profile.displayName);
    setBiography(profile.biography ?? "");
    setCustomStatus(profile.customStatus ?? "");
    setWebsiteUrl(profile.websiteUrl ?? "");
    setLocation(profile.location ?? "");
    const decoded = decodeProfileBanner(profile.profileBannerUrl);
    setBannerKind(decoded.kind === "image" ? "image" : decoded.kind);
    setBannerValue(decoded.value ?? "");
  }, [profile]);

  const handleSave = async () => {
    if (!profile) return;
    setValidationError(null);
    if (websiteUrl.trim()) {
      try {
        const parsed = new URL(websiteUrl.trim());
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
          setValidationError(t("profile.invalidUrl", { defaultValue: "Links must use http(s)." }));
          return;
        }
      } catch {
        setValidationError(t("profile.invalidUrl", { defaultValue: "Invalid website URL." }));
        return;
      }
    }
    setSaving(true);
    const banner =
      bannerKind === "none"
        ? null
        : encodeProfileBanner({
            kind: bannerKind,
            value: bannerValue || (bannerKind === "color" ? "#1e293b" : "slate"),
          });
    await updateProfile({
      displayName: displayName.trim() || profile.displayName,
      biography: biography.trim() || null,
      customStatus: customStatus.trim() || null,
      websiteUrl: websiteUrl.trim() || null,
      location: location.trim() || null,
      profileBannerUrl: banner,
    });
    setSaving(false);
  };

  if (loading && !profile) {
    return <p className="text-sm text-content-muted">{t("common.loading")}</p>;
  }
  if (!profile) {
    return <p className="text-sm text-content-muted">{t("profile.loadError")}</p>;
  }

  return (
    <SettingsSection
      title={t("settings.nav.profile")}
      description={t("settings.profileDescription")}
      action={<SaveFeedback state={saveState} />}
    >
      <AvatarUploader
        displayName={displayName || profile.displayName}
        avatarUrl={profile.avatarUrl}
        uploading={avatarUploading}
        error={avatarError}
        onUpload={uploadAvatar}
        onRemove={removeAvatar}
      />

      <div className="border-b border-border px-4 py-3">
        <p className="mb-2 text-xs font-medium text-content">{t("profile.banner", { defaultValue: "Banner" })}</p>
        <div className="mb-2 overflow-hidden rounded-md">
          <ProfileBanner
            banner={
              bannerKind === "none"
                ? { kind: "none", value: null }
                : { kind: bannerKind, value: bannerValue || (bannerKind === "color" ? "#1e293b" : "slate") }
            }
            heightClass="h-16"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {(["none", "color", "gradient"] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              className={cn(
                "rounded px-2 py-1 text-[11px]",
                bannerKind === kind ? "bg-selected text-selected-fg" : "bg-bg-hover text-content-muted",
              )}
              onClick={() => {
                setBannerKind(kind);
                if (kind === "color" && !bannerValue.startsWith("#")) setBannerValue("#1e293b");
                if (kind === "gradient") setBannerValue("slate");
              }}
            >
              {kind}
            </button>
          ))}
        </div>
        {bannerKind === "color" && (
          <input
            type="color"
            value={bannerValue || "#1e293b"}
            onChange={(e) => setBannerValue(e.target.value)}
            className="mt-2 h-8 w-16 cursor-pointer rounded border border-border bg-transparent"
          />
        )}
        {bannerKind === "gradient" && (
          <select
            value={bannerValue || "slate"}
            onChange={(e) => setBannerValue(e.target.value)}
            className="mt-2 rounded border border-border bg-bg px-2 py-1 text-xs text-content"
          >
            {PROFILE_GRADIENTS.map((g) => (
              <option key={g.id} value={g.id}>
                {t(g.labelKey, { defaultValue: g.id })}
              </option>
            ))}
          </select>
        )}
        {bannerKind === "image" && profile.profileBannerUrl && !profile.profileBannerUrl.startsWith("orrbit:") && (
          <p className="mt-1 text-[11px] text-content-faint">
            {t("profile.bannerImageHint", { defaultValue: "Image banner URL is set. Clear via None to remove." })}
          </p>
        )}
      </div>

      <TextFieldRow
        label={t("profile.displayName")}
        value={displayName}
        onChange={setDisplayName}
      />
      <TextFieldRow
        label={t("profile.username")}
        description={t("profile.usernameReadOnly")}
        value={profile.username ?? ""}
        disabled
        onChange={() => {}}
      />
      <div className="border-b border-border px-4 py-3">
        <label className="text-sm text-content">{t("profile.biography", { defaultValue: "Biography" })}</label>
        <textarea
          value={biography}
          onChange={(e) => setBiography(e.target.value.slice(0, 500))}
          rows={4}
          className="mt-1 w-full rounded-md border border-border bg-bg px-3 py-2 text-sm text-content"
          maxLength={500}
        />
        <p className="mt-1 text-[10px] text-content-faint">{biography.length}/500</p>
      </div>
      <TextFieldRow
        label={t("profile.customStatus", { defaultValue: "Custom status" })}
        value={customStatus}
        onChange={(v) => setCustomStatus(v.slice(0, 128))}
      />
      <TextFieldRow
        label={t("profile.website", { defaultValue: "Website" })}
        value={websiteUrl}
        onChange={setWebsiteUrl}
      />
      <TextFieldRow
        label={t("profile.location", { defaultValue: "Location" })}
        value={location}
        onChange={setLocation}
      />
      <SectionNavLink
        label={t("settings.nav.privacy")}
        description={t("profile.privacyShortcut", {
          defaultValue: "Control who can see your email, status, and mutual workspaces.",
        })}
        onClick={() => setSettingsSection("account.privacy")}
      />
      {validationError && <p className="px-4 text-xs text-danger">{validationError}</p>}
      <div className="border-t border-border px-4 py-4">
        <Button
          size="sm"
          loading={saving || saveState === "saving"}
          onClick={() => void handleSave()}
        >
          {t("profile.saveProfile")}
        </Button>
      </div>
    </SettingsSection>
  );
}

export function SecuritySection() {
  const { t, i18n } = useTranslation();
  const profile = useSettingsStore((s) => s.profile);
  const sessions = useSettingsStore((s) => s.sessions);
  const saveState = useSettingsStore((s) => s.saveState);
  const changePassword = useSettingsStore((s) => s.changePassword);
  const updateSession = useSettingsStore((s) => s.updateSession);
  const revokeSession = useSettingsStore((s) => s.revokeSession);
  const revokeOtherSessions = useSettingsStore((s) => s.revokeOtherSessions);
  const refreshSessions = useSettingsStore((s) => s.refreshSessions);
  const disableAccount = useSettingsStore((s) => s.disableAccount);
  const deleteAccount = useSettingsStore((s) => s.deleteAccount);
  const refreshProfile = useSettingsStore((s) => s.hydrateAccount);
  const preferenceDocument = useSettingsStore((s) => s.preferenceDocument);
  const updatePreferenceSection = useSettingsStore((s) => s.updatePreferenceSection);
  const sessionId = useAuthStore((s) => s.sessionId);
  const accountId = useAuthStore((s) => s.user?.id);
  const updateUser = useAuthStore((s) => s.updateUser);
  const logout = useAuthStore((s) => s.logout);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [sessionName, setSessionName] = useState("");
  const [disableOpen, setDisableOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState("");
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [eraseDeletedAccountData, setEraseDeletedAccountData] = useState(true);
  const [cryptographicDirectory, setCryptographicDirectory] =
    useState<CryptographicDeviceDirectoryDTO | null>(null);
  const [cryptographicDeviceBusy, setCryptographicDeviceBusy] = useState(false);
  const [cryptographicDeviceError, setCryptographicDeviceError] = useState<
    string | null
  >(null);
  const showCryptographicFoundation = isFeatureEnabled(
    "e2eeFoundationEnabled",
  );

  const [twoFactorSetupPassword, setTwoFactorSetupPassword] = useState("");
  const [twoFactorVerifyCode, setTwoFactorVerifyCode] = useState("");
  const [twoFactorDisablePassword, setTwoFactorDisablePassword] = useState("");
  const [twoFactorDisableCode, setTwoFactorDisableCode] = useState("");
  const [otpauthUrl, setOtpauthUrl] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [twoFactorBusy, setTwoFactorBusy] = useState(false);
  const [twoFactorMessage, setTwoFactorMessage] = useState<string | null>(null);

  const [newEmail, setNewEmail] = useState("");
  const [emailChangePassword, setEmailChangePassword] = useState("");
  const [emailMessage, setEmailMessage] = useState<string | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);

  const [newUsername, setNewUsername] = useState("");
  const [usernameAvailable, setUsernameAvailable] = useState(false);
  const [usernameMessage, setUsernameMessage] = useState<string | null>(null);
  const [usernameBusy, setUsernameBusy] = useState(false);

  const activeSessions = sessions.filter((session) => !session.revokedAt);

  useEffect(() => {
    if (!otpauthUrl) {
      setQrDataUrl(null);
      return;
    }
    void QRCode.toDataURL(otpauthUrl, { margin: 1, width: 180 }).then(setQrDataUrl);
  }, [otpauthUrl]);

  useEffect(() => {
    if (profile?.username) setNewUsername(profile.username);
  }, [profile?.username]);

  useEffect(() => {
    if (!showCryptographicFoundation) return;
    void api
      .listCryptographicDevices()
      .then(setCryptographicDirectory)
      .catch(() =>
        setCryptographicDeviceError("Foundation device list is unavailable."),
      );
  }, [showCryptographicFoundation]);

  const registerCryptographicFoundation = async () => {
    if (!accountId) return;
    setCryptographicDeviceBusy(true);
    setCryptographicDeviceError(null);
    try {
      const directory = await api.registerFoundationCryptographicDevice({
        displayName: "This Orrbit desktop installation",
        platform: "windows-desktop",
      });
      const device = directory.devices.at(-1);
      if (!device) throw new Error("Missing registered device");
      await window.orrbit.e2eeFoundation.initialize({
        accountId,
        deviceId: device.id,
        deviceDirectoryVersion: directory.version,
      });
      setCryptographicDirectory(directory);
    } catch {
      setCryptographicDeviceError(
        "Registration or protected local initialization failed.",
      );
    } finally {
      setCryptographicDeviceBusy(false);
    }
  };

  const revokeCryptographicFoundation = async (deviceId: string) => {
    setCryptographicDeviceBusy(true);
    setCryptographicDeviceError(null);
    try {
      setCryptographicDirectory(
        await api.revokeCryptographicDevice(deviceId),
      );
    } catch {
      setCryptographicDeviceError("Foundation device revocation failed.");
    } finally {
      setCryptographicDeviceBusy(false);
    }
  };

  const submitPassword = async () => {
    setPasswordMessage(null);
    const ok = await changePassword({ currentPassword, newPassword });
    if (ok) {
      setCurrentPassword("");
      setNewPassword("");
      setPasswordMessage(t("security.password.updated"));
    } else {
      setPasswordMessage(t("security.password.error"));
    }
  };

  const startRename = (id: string, name: string) => {
    setEditingSessionId(id);
    setSessionName(name);
  };

  const submitRename = async () => {
    if (!editingSessionId) return;
    await updateSession(editingSessionId, { name: sessionName.trim() });
    setEditingSessionId(null);
    setSessionName("");
  };

  const startTwoFactorSetup = async () => {
    setTwoFactorBusy(true);
    setTwoFactorMessage(null);
    try {
      const result = await api.setupTwoFactor(twoFactorSetupPassword);
      setOtpauthUrl(result.otpauthUrl);
      setTwoFactorSetupPassword("");
    } catch {
      setTwoFactorMessage(t("security.twoFactor.setupError"));
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const verifyTwoFactorSetup = async () => {
    setTwoFactorBusy(true);
    setTwoFactorMessage(null);
    try {
      const result = await api.verifyTwoFactor(twoFactorVerifyCode);
      setRecoveryCodes(result.recoveryCodes);
      setOtpauthUrl(null);
      setTwoFactorVerifyCode("");
      setTwoFactorMessage(t("security.twoFactor.enabled"));
      await refreshProfile();
    } catch {
      setTwoFactorMessage(t("security.twoFactor.verifyError"));
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const disableTwoFactor = async () => {
    setTwoFactorBusy(true);
    setTwoFactorMessage(null);
    try {
      await api.disableTwoFactor({
        password: twoFactorDisablePassword,
        code: twoFactorDisableCode,
      });
      setTwoFactorDisablePassword("");
      setTwoFactorDisableCode("");
      setRecoveryCodes(null);
      setTwoFactorMessage(t("security.twoFactor.disabled"));
      await refreshProfile();
    } catch {
      setTwoFactorMessage(t("security.twoFactor.disableError"));
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const resendVerification = async () => {
    if (!profile?.email) return;
    setEmailBusy(true);
    setEmailMessage(null);
    try {
      await api.resendVerificationEmail(profile.email);
      setEmailMessage(t("security.emailVerification.resent"));
    } catch {
      setEmailMessage(t("security.emailVerification.resendError"));
    } finally {
      setEmailBusy(false);
    }
  };

  const submitEmailChange = async () => {
    setEmailBusy(true);
    setEmailMessage(null);
    try {
      await api.requestEmailChange({ newEmail, password: emailChangePassword });
      setNewEmail("");
      setEmailChangePassword("");
      setEmailMessage(t("security.emailChange.pending"));
      await refreshProfile();
    } catch {
      setEmailMessage(t("security.emailChange.error"));
    } finally {
      setEmailBusy(false);
    }
  };

  const submitUsernameChange = async () => {
    if (!usernameAvailable) return;
    setUsernameBusy(true);
    setUsernameMessage(null);
    try {
      const result = await api.changeUsername({ username: newUsername });
      await updateUser(result.user);
      setUsernameMessage(t("security.username.changed"));
      await refreshProfile();
    } catch {
      setUsernameMessage(t("security.username.changeError"));
    } finally {
      setUsernameBusy(false);
    }
  };

  const usernameCooldownDate = profile?.usernameChangeAvailableAt
    ? new Date(profile.usernameChangeAvailableAt)
    : null;
  const usernameOnCooldown =
    usernameCooldownDate !== null && usernameCooldownDate.getTime() > Date.now();

  return (
    <div className="flex flex-col gap-8">
      <SettingsSection
        title={t("settings.nav.security")}
        description={t("security.sectionDescription")}
        action={<SaveFeedback state={saveState} />}
      >
        <SectionNavLink
          label={t("security.alerts.label")}
          description="Canonical control: Notifications → Security alerts."
          onClick={() => useUiStore.getState().setSettingsSection("application.notifications")}
        />
        <div className="border-t border-border px-4 py-4">
          <h3 className="text-sm font-medium text-content">{t("security.password.title")}</h3>
          <div className="mt-3 flex flex-col gap-3">
            <TextFieldRow
              label={t("security.password.current")}
              type="password"
              value={currentPassword}
              onChange={setCurrentPassword}
            />
            <TextFieldRow
              label={t("security.password.new")}
              type="password"
              value={newPassword}
              onChange={setNewPassword}
            />
            {newPassword.length > 0 && (
              <div className="px-0 sm:px-0">
                <PasswordStrengthField password={newPassword} />
              </div>
            )}
            <div className="flex items-center gap-3">
              <Button
                size="sm"
                disabled={
                  !currentPassword ||
                  !newPassword ||
                  newPassword.length < LIMITS.PASSWORD_MIN
                }
                onClick={() => void submitPassword()}
              >
                {t("security.password.update")}
              </Button>
              {passwordMessage && (
                <span className="text-xs text-content-muted">{passwordMessage}</span>
              )}
            </div>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection
        title={t("security.twoFactor.title")}
        description={t("security.twoFactor.description")}
      >
        {profile?.twoFactorEnabled ? (
          <div className="border-b border-border px-4 py-4">
            <p className="text-sm text-success">{t("security.twoFactor.statusEnabled")}</p>
            <div className="mt-3 flex flex-col gap-3">
              <TextFieldRow
                label={t("security.password.current")}
                type="password"
                value={twoFactorDisablePassword}
                onChange={setTwoFactorDisablePassword}
              />
              <TextFieldRow
                label={t("security.twoFactor.codeLabel")}
                value={twoFactorDisableCode}
                onChange={setTwoFactorDisableCode}
              />
              <Button
                size="sm"
                variant="danger"
                loading={twoFactorBusy}
                disabled={!twoFactorDisablePassword || !twoFactorDisableCode}
                onClick={() => void disableTwoFactor()}
              >
                {t("security.twoFactor.disable")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="border-b border-border px-4 py-4">
            <p className="text-sm text-content-muted">{t("security.twoFactor.statusDisabled")}</p>
            {!otpauthUrl ? (
              <div className="mt-3 flex flex-col gap-3">
                <TextFieldRow
                  label={t("security.password.current")}
                  type="password"
                  value={twoFactorSetupPassword}
                  onChange={setTwoFactorSetupPassword}
                />
                <Button
                  size="sm"
                  loading={twoFactorBusy}
                  disabled={!twoFactorSetupPassword}
                  onClick={() => void startTwoFactorSetup()}
                >
                  {t("security.twoFactor.startSetup")}
                </Button>
              </div>
            ) : (
              <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row sm:items-start">
                {qrDataUrl && (
                  <img
                    src={qrDataUrl}
                    alt={t("security.twoFactor.qrAlt")}
                    className="rounded-lg border border-border bg-white p-2"
                  />
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-3">
                  <p className="text-xs text-content-muted">{t("security.twoFactor.scanHint")}</p>
                  <TextFieldRow
                    label={t("security.twoFactor.codeLabel")}
                    value={twoFactorVerifyCode}
                    onChange={setTwoFactorVerifyCode}
                  />
                  <Button
                    size="sm"
                    loading={twoFactorBusy}
                    disabled={twoFactorVerifyCode.length < 6}
                    onClick={() => void verifyTwoFactorSetup()}
                  >
                    {t("security.twoFactor.verify")}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
        {recoveryCodes && (
          <div className="px-4 py-4">
            <h4 className="text-sm font-medium text-content">
              {t("security.twoFactor.recoveryCodesTitle")}
            </h4>
            <p className="mt-1 text-xs text-content-muted">
              {t("security.twoFactor.recoveryCodesHint")}
            </p>
            <ul className="mt-3 grid grid-cols-2 gap-2 rounded-md border border-border bg-bg px-3 py-3 font-mono text-xs text-content">
              {recoveryCodes.map((code) => (
                <li key={code}>{code}</li>
              ))}
            </ul>
          </div>
        )}
        {twoFactorMessage && (
          <p className="px-4 pb-4 text-xs text-content-muted">{twoFactorMessage}</p>
        )}
      </SettingsSection>

      <SettingsSection
        title={t("security.email.title")}
        description={t("security.email.description")}
      >
        <SettingsRow label={t("security.emailVerification.statusLabel")}>
          <span
            className={
              profile?.emailVerified ? "text-sm text-success" : "text-sm text-yellow-500"
            }
          >
            {profile?.emailVerified
              ? t("security.emailVerification.verified")
              : t("security.emailVerification.unverified")}
          </span>
        </SettingsRow>
        {!profile?.emailVerified && (
          <div className="border-t border-border px-4 py-3">
            <Button size="sm" variant="subtle" loading={emailBusy} onClick={() => void resendVerification()}>
              {t("security.emailVerification.resend")}
            </Button>
            {emailMessage && (
              <p className="mt-2 text-xs text-content-muted">{emailMessage}</p>
            )}
          </div>
        )}
        <div className="border-t border-border px-4 py-4">
          <h3 className="text-sm font-medium text-content">{t("security.emailChange.title")}</h3>
          {profile?.pendingEmail && (
            <p className="mt-1 text-xs text-content-muted">
              {t("security.emailChange.pendingConfirmation", { email: profile.pendingEmail })}
            </p>
          )}
          <div className="mt-3 flex flex-col gap-3">
            <TextFieldRow
              label={t("security.emailChange.newEmail")}
              type="email"
              value={newEmail}
              onChange={setNewEmail}
            />
            <TextFieldRow
              label={t("security.password.current")}
              type="password"
              value={emailChangePassword}
              onChange={setEmailChangePassword}
            />
            <Button
              size="sm"
              loading={emailBusy}
              disabled={!newEmail || !emailChangePassword}
              onClick={() => void submitEmailChange()}
            >
              {t("security.emailChange.submit")}
            </Button>
            {emailMessage && profile?.emailVerified && (
              <p className="text-xs text-content-muted">{emailMessage}</p>
            )}
          </div>
        </div>
      </SettingsSection>

      <SettingsSection
        title={t("security.username.changeTitle")}
        description={t("security.username.changeDescription")}
      >
        {usernameOnCooldown && usernameCooldownDate && (
          <div className="border-b border-border px-4 py-3">
            <p className="text-xs text-content-muted">
              {t("security.username.cooldown", {
                date: usernameCooldownDate.toLocaleDateString(i18n.language),
              })}
            </p>
          </div>
        )}
        <div className="px-4 py-4">
          <UsernameField
            label={t("security.username.label")}
            value={newUsername}
            onChange={setNewUsername}
            onAvailabilityChange={setUsernameAvailable}
            excludeUsername={profile?.username ?? undefined}
            disabled={usernameOnCooldown}
          />
          <div className="mt-3 flex items-center gap-3">
            <Button
              size="sm"
              loading={usernameBusy}
              disabled={usernameOnCooldown || !usernameAvailable}
              onClick={() => void submitUsernameChange()}
            >
              {t("security.username.changeSubmit")}
            </Button>
            {usernameMessage && (
              <span className="text-xs text-content-muted">{usernameMessage}</span>
            )}
          </div>
        </div>
      </SettingsSection>

      <SettingsSection
        title={t("security.sessions.title")}
        description={t("security.sessions.description")}
        action={
          <Button size="sm" variant="subtle" onClick={() => void refreshSessions()}>
            {t("common.retry")}
          </Button>
        }
      >
        <SettingsRow
          label="Login credential storage"
          description="The refresh credential is protected with Electron safeStorage for this Windows user and is not exposed through the renderer bridge. A process running as the same Windows user may still be able to request decryption. This is not E2EE."
        >
          <span className="text-sm text-success">Protected for this Windows user</span>
        </SettingsRow>
        {activeSessions.length === 0 ? (
          <p className="px-4 py-4 text-sm text-content-muted">{t("security.sessions.empty")}</p>
        ) : (
          activeSessions.map((session) => (
            <DeviceCard
              key={session.id}
              current={session.id === sessionId}
              title={
                editingSessionId === session.id ? (
                  <input
                    value={sessionName}
                    onChange={(event) => setSessionName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void submitRename();
                      if (event.key === "Escape") setEditingSessionId(null);
                    }}
                    className="h-8 w-full max-w-xs rounded border border-border bg-bg px-2 text-sm text-content"
                  />
                ) : (
                  session.name
                )
              }
              subtitle={session.userAgent ?? session.platform ?? t("security.sessions.unknownDevice")}
              meta={`${t("security.sessions.lastActive")} ${new Date(session.lastActiveAt).toLocaleString()}${
                session.ipAddress ? ` · ${session.ipAddress}` : ""
              }`}
              trusted={session.trusted}
              actions={
                <>
                  {editingSessionId === session.id ? (
                    <Button size="sm" onClick={() => void submitRename()}>
                      {t("common.save")}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => startRename(session.id, session.name)}
                    >
                      {t("settings.security.renameSession")}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="subtle"
                    onClick={() =>
                      void updateSession(session.id, { trusted: !session.trusted })
                    }
                  >
                    {session.trusted
                      ? t("security.sessions.untrust")
                        : t("settings.security.trustSession")}
                  </Button>
                  {session.id !== sessionId && (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => void revokeSession(session.id)}
                    >
                      {t("settings.security.revokeSession")}
                    </Button>
                  )}
                </>
              }
            />
          ))
        )}
        {activeSessions.length > 1 && (
          <div className="flex flex-wrap gap-2 border-t border-border px-4 py-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void revokeOtherSessions(sessionId ?? undefined)}
            >
              {t("settings.security.revokeOthers")}
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                if (
                  !window.confirm(
                    "Sign out every Orrbit session? Unsent drafts and queued messages stay on this device.",
                  )
                ) {
                  return;
                }
                void revokeOtherSessions().then((ok) => {
                  if (ok) void logout();
                });
              }}
            >
              Sign out all login sessions
            </Button>
          </div>
        )}
      </SettingsSection>

      {showCryptographicFoundation && (
        <SettingsSection
          title="Future encryption devices — internal foundation"
          description={`${SECURITY_LABELS.E2EE_UNAVAILABLE}. These records are separate from login sessions and contain no cryptographic identity or private key.`}
          action={
            <Button
              size="sm"
              variant="subtle"
              disabled={cryptographicDeviceBusy}
              onClick={() => void registerCryptographicFoundation()}
            >
              Register foundation record
            </Button>
          }
        >
          <SettingsRow
            label="Device directory"
            description="The version increases when a future recipient record changes. INCOMPLETE devices cannot receive encrypted content."
          >
            <span className="text-sm text-content-muted">
              Version {cryptographicDirectory?.version ?? "—"}
            </span>
          </SettingsRow>
          {cryptographicDeviceError && (
            <p role="alert" className="px-4 py-3 text-sm text-danger">
              {cryptographicDeviceError}
            </p>
          )}
          {cryptographicDirectory?.devices.map((device) => (
            <article
              key={device.id}
              className="flex flex-col gap-2 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="text-sm font-medium text-content">
                  {device.displayName}
                </p>
                <p className="text-xs text-content-muted">
                  {device.state} · No protocol identity
                </p>
              </div>
              {device.state !== "REVOKED" && (
                <Button
                  size="sm"
                  variant="danger"
                  disabled={cryptographicDeviceBusy}
                  onClick={() =>
                    void revokeCryptographicFoundation(device.id)
                  }
                >
                  Revoke foundation record
                </Button>
              )}
            </article>
          ))}
        </SettingsSection>
      )}

      <DangerZone
        title={t("security.dangerZone.title")}
        description={t("security.dangerZone.description")}
      >
        <SettingsRow
          label={t("settings.security.disableAccount")}
          description={t("security.dangerZone.disableDescription")}
        >
          <Button variant="danger" size="sm" onClick={() => setDisableOpen(true)}>
            {t("common.disable")}
          </Button>
        </SettingsRow>
        <SettingsRow
          label={t("settings.security.deleteAccount")}
          description={t("security.dangerZone.deleteDescription")}
        >
          <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
            {t("common.delete")}
          </Button>
        </SettingsRow>
      </DangerZone>

      <ConfirmDialog
        open={disableOpen}
        title={t("settings.security.disableAccount")}
        description={t("security.dangerZone.disableConfirm")}
        confirmLabel={t("settings.security.disableAccount")}
        destructive
        loading={saveState === "saving"}
        onCancel={() => {
          setDisableOpen(false);
          setConfirmPassword("");
        }}
        onConfirm={() => {
          void disableAccount(confirmPassword).then((ok) => {
            if (ok) {
              setDisableOpen(false);
              setConfirmPassword("");
            }
          });
        }}
      >
        <TextFieldRow
          label={t("auth.password")}
          type="password"
          value={confirmPassword}
          onChange={setConfirmPassword}
        />
      </ConfirmDialog>

      <ConfirmDialog
        open={deleteOpen}
        title={t("settings.security.deleteAccount")}
        description={t("security.dangerZone.deleteConfirm")}
        confirmLabel={t("settings.security.deleteAccount")}
        destructive
        loading={saveState === "saving"}
        onCancel={() => {
          setDeleteOpen(false);
          setConfirmPassword("");
          setDeleteConfirmation("");
        }}
        onConfirm={() => {
          void deleteAccount(
            confirmPassword,
            deleteConfirmation,
            eraseDeletedAccountData,
          ).then((ok) => {
            if (ok) {
              setDeleteOpen(false);
              setConfirmPassword("");
              setDeleteConfirmation("");
            }
          });
        }}
      >
        <TextFieldRow
          label={t("auth.password")}
          type="password"
          value={confirmPassword}
          onChange={setConfirmPassword}
        />
        <TextFieldRow
          label={`Type DELETE ${profile?.username ?? ""}`}
          value={deleteConfirmation}
          onChange={setDeleteConfirmation}
        />
        <label className="flex items-center gap-2 text-sm text-content-muted">
          <input
            type="checkbox"
            checked={eraseDeletedAccountData}
            onChange={(event) => setEraseDeletedAccountData(event.target.checked)}
          />
          Remove this account's offline drafts, queue, attachments, and cache from this device
        </label>
      </ConfirmDialog>
    </div>
  );
}

export function PrivacySection() {
  const { t } = useTranslation();
  const preferenceDocument = useSettingsStore((s) => s.preferenceDocument);
  const updatePreferenceSection = useSettingsStore((s) => s.updatePreferenceSection);
  const saveState = useSettingsStore((s) => s.saveState);
  const privacy = preferenceDocument.privacy;

  const dmAudienceOptions = [
    { value: "everyone", label: t("dm.privacy.everyone") },
    { value: "shared_workspace", label: t("dm.privacy.sharedWorkspace") },
    { value: "contacts", label: t("dm.privacy.contacts") },
    { value: "nobody", label: t("dm.privacy.nobody") },
  ];

  return (
    <SettingsSection
      title={t("settings.nav.privacy")}
      description={t("dm.privacy.profileInfoDescription")}
      action={<SaveFeedback state={saveState} />}
    >
      <SelectRow
        label={t("dm.privacy.whoCanFindByUsername")}
        value={privacy.whoCanFindByUsername}
        options={dmAudienceOptions}
        onChange={(whoCanFindByUsername) =>
          void updatePreferenceSection("privacy", {
            whoCanFindByUsername:
              whoCanFindByUsername as typeof privacy.whoCanFindByUsername,
          })
        }
      />
      <SelectRow
        label={t("dm.privacy.whoCanFindByDisplayName")}
        value={privacy.whoCanFindByDisplayName}
        options={dmAudienceOptions}
        onChange={(whoCanFindByDisplayName) =>
          void updatePreferenceSection("privacy", {
            whoCanFindByDisplayName:
              whoCanFindByDisplayName as typeof privacy.whoCanFindByDisplayName,
          })
        }
      />
      <SelectRow
        label={t("dm.privacy.whoCanSendContactRequest")}
        value={privacy.whoCanSendContactRequest}
        options={dmAudienceOptions}
        onChange={(whoCanSendContactRequest) =>
          void updatePreferenceSection("privacy", {
            whoCanSendContactRequest:
              whoCanSendContactRequest as typeof privacy.whoCanSendContactRequest,
            allowContactRequests: whoCanSendContactRequest !== "nobody",
            allowFriendRequests: whoCanSendContactRequest !== "nobody",
          })
        }
      />
      <SelectRow
        label={t("dm.privacy.whoCanMessage")}
        value={privacy.whoCanMessageRequest}
        options={dmAudienceOptions}
        onChange={(whoCanMessageRequest) =>
          void updatePreferenceSection("privacy", {
            whoCanMessageRequest: whoCanMessageRequest as typeof privacy.whoCanMessageRequest,
            allowDirectMessages: whoCanMessageRequest !== "nobody",
          })
        }
      />
      <SelectRow
        label={t("dm.privacy.whoCanSeeOnline")}
        value={privacy.whoCanSeeOnlineStatus}
        options={dmAudienceOptions}
        onChange={(whoCanSeeOnlineStatus) =>
          void updatePreferenceSection("privacy", {
            whoCanSeeOnlineStatus: whoCanSeeOnlineStatus as typeof privacy.whoCanSeeOnlineStatus,
            showOnlineStatus: whoCanSeeOnlineStatus !== "nobody",
          })
        }
      />
      <SelectRow
        label={t("dm.privacy.whoCanSeeLastActive")}
        value={privacy.whoCanSeeLastActive}
        options={dmAudienceOptions}
        onChange={(whoCanSeeLastActive) =>
          void updatePreferenceSection("privacy", {
            whoCanSeeLastActive: whoCanSeeLastActive as typeof privacy.whoCanSeeLastActive,
          })
        }
      />
      <SelectRow
        label={t("dm.privacy.whoCanSeeEmail")}
        description={t("dm.privacy.whoCanSeeEmailHint")}
        value={privacy.whoCanSeeEmail}
        options={dmAudienceOptions}
        onChange={(whoCanSeeEmail) =>
          void updatePreferenceSection("privacy", {
            whoCanSeeEmail: whoCanSeeEmail as typeof privacy.whoCanSeeEmail,
          })
        }
      />
      <SelectRow
        label={t("dm.privacy.whoCanSeeJoinedAt")}
        description={t("dm.privacy.whoCanSeeJoinedAtHint")}
        value={privacy.whoCanSeeJoinedAt}
        options={dmAudienceOptions}
        onChange={(whoCanSeeJoinedAt) =>
          void updatePreferenceSection("privacy", {
            whoCanSeeJoinedAt: whoCanSeeJoinedAt as typeof privacy.whoCanSeeJoinedAt,
          })
        }
      />
      <SelectRow
        label={t("dm.privacy.whoCanSeeBiography", { defaultValue: "Who can see my biography" })}
        value={privacy.whoCanSeeBiography ?? "shared_workspace"}
        options={dmAudienceOptions}
        onChange={(whoCanSeeBiography) =>
          void updatePreferenceSection("privacy", {
            whoCanSeeBiography: whoCanSeeBiography as typeof privacy.whoCanSeeBiography,
          })
        }
      />
      <SelectRow
        label={t("dm.privacy.whoCanSeeLinks", { defaultValue: "Who can see my links" })}
        value={privacy.whoCanSeeLinks ?? "shared_workspace"}
        options={dmAudienceOptions}
        onChange={(whoCanSeeLinks) =>
          void updatePreferenceSection("privacy", {
            whoCanSeeLinks: whoCanSeeLinks as typeof privacy.whoCanSeeLinks,
          })
        }
      />
      <ToggleRow
        label={t("dm.privacy.sendReadReceipts")}
        checked={privacy.sendReadReceipts}
        onChange={(sendReadReceipts) =>
          void updatePreferenceSection("privacy", {
            sendReadReceipts,
            readReceipts: sendReadReceipts,
          })
        }
      />
      <ToggleRow
        label={t("dm.privacy.sendTyping")}
        checked={privacy.sendTypingIndicators}
        onChange={(sendTypingIndicators) =>
          void updatePreferenceSection("privacy", {
            sendTypingIndicators,
            typingIndicators: sendTypingIndicators,
          })
        }
      />
      <ToggleRow
        label={t("dm.privacy.showSharedWorkspaces")}
        checked={privacy.showSharedWorkspaces}
        onChange={(showSharedWorkspaces) =>
          void updatePreferenceSection("privacy", { showSharedWorkspaces })
        }
      />
      <ComingLaterRow
        label="Show activity status"
        reason="Activity status visibility is not enforced by the API yet."
      />
      <ComingLaterRow
        label="Profile visibility"
        reason={featureReason("profileDiscovery")}
      />
      <ComingLaterRow
        label="Who can add me to groups"
        reason="Group invitation policy is not enforced yet."
      />
      <ComingLaterRow
        label="Personalized recommendations"
        reason="Recommendations are not implemented."
      />
      <ComingLaterRow
        label="Usage analytics"
        reason={featureReason("usageAnalytics")}
      />
    </SettingsSection>
  );
}
