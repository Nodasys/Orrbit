import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuthStore } from "../../../store/auth.js";
import { useSettingsStore } from "../../../store/settings.js";
import { Avatar } from "../../ui/Avatar.js";
import { Button } from "../../ui/Button.js";
import {
  ConfirmDialog,
  DangerZone,
  DeviceCard,
  SaveFeedback,
  SettingsRow,
  SettingsSection,
  TextFieldRow,
  ToggleRow,
  SelectRow,
} from "../SettingsControls.js";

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
      title={t("settings.nav.myAccount", { defaultValue: "My account" })}
      description={t("settings.accountDescription", {
        defaultValue: "Your account details and identifiers.",
      })}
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
      <SettingsRow label={t("settings.memberSince", { defaultValue: "Member since" })}>
        <span className="text-sm text-content">
          {new Date(user.createdAt).toLocaleDateString(i18n.language)}
        </span>
      </SettingsRow>
      <SettingsRow
        label={t("settings.userId", { defaultValue: "User ID" })}
        description={t("settings.userIdHint", {
          defaultValue: "Use this when contacting support.",
        })}
      >
        <div className="flex items-center gap-2">
          <code className="truncate text-xs text-content-faint">{user.id}</code>
          <Button size="sm" variant="subtle" onClick={() => void copyId()}>
            {copied ? "Copied" : "Copy"}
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
  const saveState = useSettingsStore((s) => s.saveState);
  const loading = useSettingsStore((s) => s.loading);

  const [displayName, setDisplayName] = useState(profile?.displayName ?? "");
  const [username, setUsername] = useState(profile?.username ?? "");
  const [jobTitle, setJobTitle] = useState(profile?.jobTitle ?? "");
  const [company, setCompany] = useState(profile?.company ?? "");
  const [location, setLocation] = useState(profile?.location ?? "");
  const [phone, setPhone] = useState(profile?.phone ?? "");
  const [pronouns, setPronouns] = useState(profile?.pronouns ?? "");
  const [biography, setBiography] = useState(profile?.biography ?? "");
  const [customStatus, setCustomStatus] = useState(profile?.customStatus ?? "");
  const [websiteUrl, setWebsiteUrl] = useState(profile?.websiteUrl ?? "");
  const [timeZone, setTimeZone] = useState(profile?.timeZone ?? "");

  useEffect(() => {
    if (!profile) return;
    setDisplayName(profile.displayName);
    setUsername(profile.username ?? "");
    setJobTitle(profile.jobTitle ?? "");
    setCompany(profile.company ?? "");
    setLocation(profile.location ?? "");
    setPhone(profile.phone ?? "");
    setPronouns(profile.pronouns ?? "");
    setBiography(profile.biography ?? "");
    setCustomStatus(profile.customStatus ?? "");
    setWebsiteUrl(profile.websiteUrl ?? "");
    setTimeZone(profile.timeZone ?? "");
  }, [profile]);

  const saveField = (patch: Record<string, string | null>) => {
    void updateProfile(patch);
  };

  if (loading && !profile) {
    return <p className="text-sm text-content-muted">Loading profile…</p>;
  }
  if (!profile) {
    return (
      <p className="text-sm text-content-muted">
        Profile could not be loaded. Check your connection and try again.
      </p>
    );
  }

  return (
    <SettingsSection
      title={t("settings.nav.profile", { defaultValue: "Profile" })}
      description={t("settings.profileDescription", {
        defaultValue: "Information visible to others in your workspace.",
      })}
      action={<SaveFeedback state={saveState} />}
    >
      <TextFieldRow
        label="Display name"
        value={displayName}
        onChange={setDisplayName}
        onBlur={() => saveField({ displayName: displayName.trim() || profile.displayName })}
      />
      <TextFieldRow
        label="Username"
        value={username}
        placeholder="username"
        onChange={setUsername}
        onBlur={() => saveField({ username: username.trim() || null })}
      />
      <TextFieldRow
        label="Job title"
        value={jobTitle}
        onChange={setJobTitle}
        onBlur={() => saveField({ jobTitle: jobTitle.trim() || null })}
      />
      <TextFieldRow
        label="Company"
        value={company}
        onChange={setCompany}
        onBlur={() => saveField({ company: company.trim() || null })}
      />
      <TextFieldRow
        label="Location"
        value={location}
        onChange={setLocation}
        onBlur={() => saveField({ location: location.trim() || null })}
      />
      <TextFieldRow
        label="Phone"
        value={phone}
        type="tel"
        onChange={setPhone}
        onBlur={() => saveField({ phone: phone.trim() || null })}
      />
      <TextFieldRow
        label="Pronouns"
        value={pronouns}
        onChange={setPronouns}
        onBlur={() => saveField({ pronouns: pronouns.trim() || null })}
      />
      <TextFieldRow
        label="Custom status"
        value={customStatus}
        onChange={setCustomStatus}
        onBlur={() => saveField({ customStatus: customStatus.trim() || null })}
      />
      <TextFieldRow
        label="Website"
        value={websiteUrl}
        type="url"
        placeholder="https://"
        onChange={setWebsiteUrl}
        onBlur={() => saveField({ websiteUrl: websiteUrl.trim() || null })}
      />
      <TextFieldRow
        label="Time zone"
        value={timeZone}
        placeholder="Europe/Paris"
        onChange={setTimeZone}
        onBlur={() => saveField({ timeZone: timeZone.trim() || null })}
      />
      <TextFieldRow
        label="Bio"
        value={biography}
        multiline
        onChange={setBiography}
        onBlur={() => saveField({ biography: biography.trim() || null })}
      />
    </SettingsSection>
  );
}

export function SecuritySection() {
  const { t } = useTranslation();
  const sessions = useSettingsStore((s) => s.sessions);
  const saveState = useSettingsStore((s) => s.saveState);
  const changePassword = useSettingsStore((s) => s.changePassword);
  const updateSession = useSettingsStore((s) => s.updateSession);
  const revokeSession = useSettingsStore((s) => s.revokeSession);
  const revokeOtherSessions = useSettingsStore((s) => s.revokeOtherSessions);
  const refreshSessions = useSettingsStore((s) => s.refreshSessions);
  const disableAccount = useSettingsStore((s) => s.disableAccount);
  const deleteAccount = useSettingsStore((s) => s.deleteAccount);
  const preferenceDocument = useSettingsStore((s) => s.preferenceDocument);
  const updatePreferenceSection = useSettingsStore((s) => s.updatePreferenceSection);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [sessionName, setSessionName] = useState("");
  const [disableOpen, setDisableOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState("");

  const submitPassword = async () => {
    setPasswordMessage(null);
    const ok = await changePassword({ currentPassword, newPassword });
    if (ok) {
      setCurrentPassword("");
      setNewPassword("");
      setPasswordMessage("Password updated.");
    } else {
      setPasswordMessage("Could not update password.");
    }
  };

  const startRename = (sessionId: string, name: string) => {
    setEditingSessionId(sessionId);
    setSessionName(name);
  };

  const submitRename = async () => {
    if (!editingSessionId) return;
    await updateSession(editingSessionId, { name: sessionName.trim() });
    setEditingSessionId(null);
    setSessionName("");
  };

  return (
    <div className="flex flex-col gap-8">
      <SettingsSection
        title={t("settings.nav.security", { defaultValue: "Security" })}
        description="Password, active sessions, and account protection."
        action={<SaveFeedback state={saveState} />}
      >
        <ToggleRow
          label="Security alerts"
          description="Email me about suspicious sign-in activity."
          checked={preferenceDocument.security.securityAlerts}
          onChange={(securityAlerts) =>
            void updatePreferenceSection("security", { securityAlerts })
          }
        />
        <div className="border-t border-border px-4 py-4">
          <h3 className="text-sm font-medium text-content">Change password</h3>
          <div className="mt-3 flex flex-col gap-3">
            <TextFieldRow
              label="Current password"
              type="password"
              value={currentPassword}
              onChange={setCurrentPassword}
            />
            <TextFieldRow
              label="New password"
              type="password"
              value={newPassword}
              onChange={setNewPassword}
            />
            <div className="flex items-center gap-3">
              <Button
                size="sm"
                disabled={!currentPassword || !newPassword}
                onClick={() => void submitPassword()}
              >
                Update password
              </Button>
              {passwordMessage && (
                <span className="text-xs text-content-muted">{passwordMessage}</span>
              )}
            </div>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection
        title="Active sessions"
        description="Devices and browsers signed in to your account."
        action={
          <Button size="sm" variant="subtle" onClick={() => void refreshSessions()}>
            Refresh
          </Button>
        }
      >
        {sessions.length === 0 ? (
          <p className="px-4 py-4 text-sm text-content-muted">No active sessions.</p>
        ) : (
          sessions.map((session) => (
            <DeviceCard
              key={session.id}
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
              subtitle={session.userAgent ?? session.platform ?? "Unknown device"}
              meta={`Last active ${new Date(session.lastActiveAt).toLocaleString()}${
                session.ipAddress ? ` · ${session.ipAddress}` : ""
              }`}
              trusted={session.trusted}
              actions={
                <>
                  {editingSessionId === session.id ? (
                    <Button size="sm" onClick={() => void submitRename()}>
                      Save
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => startRename(session.id, session.name)}
                    >
                      Rename
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="subtle"
                    onClick={() =>
                      void updateSession(session.id, { trusted: !session.trusted })
                    }
                  >
                    {session.trusted ? "Untrust" : "Trust"}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => void revokeSession(session.id)}
                  >
                    Revoke
                  </Button>
                </>
              }
            />
          ))
        )}
        {sessions.length > 1 && (
          <div className="border-t border-border px-4 py-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void revokeOtherSessions()}
            >
              Sign out all other sessions
            </Button>
          </div>
        )}
      </SettingsSection>

      <DangerZone
        title="Danger zone"
        description="Disabling or deleting your account cannot be undone easily."
      >
        <SettingsRow label="Disable account" description="Temporarily deactivate your account.">
          <Button variant="danger" size="sm" onClick={() => setDisableOpen(true)}>
            Disable
          </Button>
        </SettingsRow>
        <SettingsRow label="Delete account" description="Permanently remove your account and data.">
          <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
            Delete
          </Button>
        </SettingsRow>
      </DangerZone>

      <ConfirmDialog
        open={disableOpen}
        title="Disable account"
        description="Enter your password to confirm. You will be signed out immediately."
        confirmLabel="Disable account"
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
          label="Password"
          type="password"
          value={confirmPassword}
          onChange={setConfirmPassword}
        />
      </ConfirmDialog>

      <ConfirmDialog
        open={deleteOpen}
        title="Delete account"
        description="This permanently deletes your account. Enter your password to confirm."
        confirmLabel="Delete account"
        destructive
        loading={saveState === "saving"}
        onCancel={() => {
          setDeleteOpen(false);
          setConfirmPassword("");
        }}
        onConfirm={() => {
          void deleteAccount(confirmPassword).then((ok) => {
            if (ok) {
              setDeleteOpen(false);
              setConfirmPassword("");
            }
          });
        }}
      >
        <TextFieldRow
          label="Password"
          type="password"
          value={confirmPassword}
          onChange={setConfirmPassword}
        />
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

  const visibilityOptions = [
    { value: "everyone", label: "Everyone" },
    { value: "workspace", label: "Workspace members" },
    { value: "nobody", label: "Nobody" },
  ];

  return (
    <SettingsSection
      title={t("settings.nav.privacy", { defaultValue: "Privacy" })}
      description="Control who can see your activity and contact you."
      action={<SaveFeedback state={saveState} />}
    >
      <ToggleRow
        label="Allow direct messages"
        checked={privacy.allowDirectMessages}
        onChange={(allowDirectMessages) =>
          void updatePreferenceSection("privacy", { allowDirectMessages })
        }
      />
      <ToggleRow
        label="Allow friend requests"
        checked={privacy.allowFriendRequests}
        onChange={(allowFriendRequests) =>
          void updatePreferenceSection("privacy", { allowFriendRequests })
        }
      />
      <ToggleRow
        label="Show online status"
        checked={privacy.showOnlineStatus}
        onChange={(showOnlineStatus) =>
          void updatePreferenceSection("privacy", { showOnlineStatus })
        }
      />
      <ToggleRow
        label="Show activity status"
        checked={privacy.showActivityStatus}
        onChange={(showActivityStatus) =>
          void updatePreferenceSection("privacy", { showActivityStatus })
        }
      />
      <ToggleRow
        label="Read receipts"
        checked={privacy.readReceipts}
        onChange={(readReceipts) =>
          void updatePreferenceSection("privacy", { readReceipts })
        }
      />
      <ToggleRow
        label="Typing indicators"
        checked={privacy.typingIndicators}
        onChange={(typingIndicators) =>
          void updatePreferenceSection("privacy", { typingIndicators })
        }
      />
      <SelectRow
        label="Profile visibility"
        value={privacy.profileVisibility}
        options={visibilityOptions}
        onChange={(profileVisibility) =>
          void updatePreferenceSection("privacy", {
            profileVisibility: profileVisibility as typeof privacy.profileVisibility,
          })
        }
      />
      <SelectRow
        label="Search visibility"
        value={privacy.searchVisibility}
        options={visibilityOptions}
        onChange={(searchVisibility) =>
          void updatePreferenceSection("privacy", {
            searchVisibility: searchVisibility as typeof privacy.searchVisibility,
          })
        }
      />
      <SelectRow
        label="Who can add me to groups"
        value={privacy.whoCanAddToGroups}
        options={visibilityOptions}
        onChange={(whoCanAddToGroups) =>
          void updatePreferenceSection("privacy", {
            whoCanAddToGroups: whoCanAddToGroups as typeof privacy.whoCanAddToGroups,
          })
        }
      />
      <ToggleRow
        label="Personalized recommendations"
        checked={privacy.personalizedRecommendations}
        onChange={(personalizedRecommendations) =>
          void updatePreferenceSection("privacy", { personalizedRecommendations })
        }
      />
      <ToggleRow
        label="Usage analytics"
        description="Help improve Orrbit by sharing anonymous usage data."
        checked={privacy.dataCollection}
        onChange={(dataCollection) =>
          void updatePreferenceSection("privacy", { dataCollection })
        }
      />
    </SettingsSection>
  );
}
