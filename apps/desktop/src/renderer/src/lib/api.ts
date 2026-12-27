import type {
  AddConversationLabelInput,
  ApiErrorDTO,
  AssignConversationInput,
  AuditEventDTO,
  AuthResultDTO,
  ChangePasswordInput,
  ChangeUsernameInput,
  ChannelDTO,
  ConversationDTO,
  ConversationMessageDTO,
  ConversationMessagePageDTO,
  ConversationPageDTO,
  CreateChannelInput,
  CreateConversationInput,
  CreateConversationMessageInput,
  CreateMessageInput,
  CreateWorkspaceInput,
  CreateWorkspaceInviteInput,
  CryptographicDeviceDirectoryDTO,
  DataExportJobDTO,
  ExportSectionsInput,
  FeatureFlagSnapshotDTO,
  IncidentLifecycle,
  InstallationAdministratorResultDTO,
  InstallationCompleteDTO,
  InstallationProgressDTO,
  InstallationReviewDTO,
  InstallationStatusDTO,
  InstalledVersionDTO,
  LabelDTO,
  LifecycleJobDTO,
  ListConversationMessagesQuery,
  ListConversationsQuery,
  ListMessagesQuery,
  Login2faInput,
  LoginInput,
  MaintenanceLifecycle,
  ManualPresenceStatus,
  MessageDTO,
  MessagePageDTO,
  NetworkOptionsDTO,
  NotificationDTO,
  NotificationPreferencesInput,
  ProfileDTO,
  PublicStatusDTO,
  RegisterInput,
  RequestAccountDeletionInput,
  RequestWorkspaceDeletionInput,
  SettingsCapabilitiesDTO,
  StatusCapabilityId,
  StatusIncidentDTO,
  StatusMaintenanceDTO,
  StatusManagementAccessDTO,
  StorageOptionDTO,
  TeamDTO,
  TransferWorkspaceOwnershipInput,
  TwoFactorSetupResultDTO,
  TwoFactorVerifyResultDTO,
  UnreadSummaryDTO,
  UpdateAvailabilityDTO,
  UpdateChannelInput,
  UpdateConfigDTO,
  UpdateConversationInput,
  UpdateConversationPriorityInput,
  UpdateConversationStatusInput,
  UpdateHistoryEntryDTO,
  UpdatePreferencesInput,
  UpdateProfileInput,
  UpdateProgressDTO,
  UpdateSessionInput,
  UpdateWorkspaceFeaturesInput,
  UpdateWorkspaceInput,
  UserDTO,
  UsernameCheckResult,
  UserPresenceDTO,
  UserSessionDTO,
  VoiceCallDTO,
  VoiceCallMode,
  VoiceChannelPresenceDTO,
  VoiceJoinDTO,
  VoiceModerationInput,
  VoiceModerationResultDTO,
  WorkspaceDTO,
  WorkspaceInviteDTO,
} from "@orrbit/shared";
import { config } from "./config.js";
import { scheduleTransfer, type TransferPriority } from "./transfer-scheduler.js";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  get field(): string | undefined {
    if (this.details && typeof this.details === "object" && "field" in this.details) {
      const field = (this.details as { field?: string }).field;
      return typeof field === "string" ? field : undefined;
    }
    return undefined;
  }

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface RuntimeTokens {
  accessToken: string;
  sessionId: string;
}

export interface OperationsBackup {
  backupId: string;
  createdAt: string;
  backendVersion: string;
  databaseSchemaVersion: string;
  kind: string;
  protected: boolean;
  archiveSizeBytes: number;
  archiveSha256: string;
  remoteCopiedAt: string | null;
  lastRestoreTest?: {
    at: string;
    result: "passed" | "failed";
    durationMs: number;
    reason?: string;
  };
}

export interface OperationsOverview {
  generatedAt: string;
  version: string;
  database: { ok: boolean; latencyMs: number; sizeBytes?: number; activeConnections?: number };
  redis: { ok: boolean; latencyMs: number; memoryBytes?: number };
  storage: { ok: boolean; totalBytes: number; freeBytes: number };
  websocket: { activeConnections: number };
  jobs: {
    queued: number;
    failed: number;
    redisQueues?: { media: number; bulk: number; scheduled: number };
  };
  resources?: {
    cpuCount: number;
    loadAverage: number[];
    memoryTotalBytes: number;
    memoryFreeBytes: number;
    processMemoryBytes: number;
  };
  synchronization: { unpublished: number; oldestUnpublishedAt: string | null };
  backup: {
    enabled: boolean;
    activeOperation: string | null;
    configuredRpoHours: number;
    configuredRtoMinutes: number;
    measuredRestoreMinutes: number | null;
    latest: OperationsBackup | null;
    offHostConfigured: boolean;
  };
  maintenance: {
    enabled: boolean;
    message: string | null;
    estimatedEndAt: string | null;
    nonEssentialJobsPaused: boolean;
  };
  migration: { name: string; appliedAt: string } | null;
  deployments: Array<{
    id: string;
    previousVersion: string;
    targetVersion: string;
    status: string;
    startedAt: string;
    completedAt: string | null;
  }>;
  incidents?: Array<{ id: string; title: string; lifecycle: string; updatedAt: string }>;
  recentErrors?: Array<{ id: string; at: string; metadata: unknown }>;
  alerts: Array<{
    key: string;
    severity: string;
    status: string;
    title: string;
    remediation: string;
    lastSeenAt: string;
  }>;
}

export interface OperationsReliabilityRun {
  runId: string;
  build: string;
  commit: string;
  environment: string;
  category: string;
  status: "passed" | "failed";
  startedAt: string;
  completedAt: string;
  durationMs: number;
  scenarios: Array<{
    name: string;
    category: string;
    status: "passed" | "failed" | "skipped";
    durationMs: number;
    metrics?: Record<string, number | string | null>;
  }>;
  regressions: Array<{
    metric: string;
    baseline: number;
    budget: number;
    actual: number;
  }>;
  logAvailable: boolean;
}

export interface OperationsReliabilityResult extends OperationsReliabilityRun {
  sanitizedLog: string[];
}

export interface OutgoingWebhookDTO {
  id: string;
  provider: "discord" | "slack" | "generic";
  name: string;
  urlPreview: string;
  events: Array<"update.published" | "member.joined">;
  enabled: boolean;
  lastAnnouncedVersion: string | null;
}

type TokensListener = (tokens: RuntimeTokens | null) => void;

/**
 * Thin API client over fetch. Injects the access token, transparently refreshes
 * it on a 401 (once), and notifies listeners so the session can be persisted.
 */
export class ApiClient {
  private accessToken: string | null = null;
  private sessionId: string | null = null;
  private refreshing: Promise<boolean> | null = null;
  private listeners = new Set<TokensListener>();

  setTokens(tokens: RuntimeTokens | null): void {
    this.accessToken = tokens?.accessToken ?? null;
    this.sessionId = tokens?.sessionId ?? null;
  }

  getAccessToken(): string | null {
    return this.accessToken;
  }

  getSessionId(): string | null {
    return this.sessionId;
  }

  getTokens(): RuntimeTokens | null {
    if (!this.accessToken || !this.sessionId) return null;
    return {
      accessToken: this.accessToken,
      sessionId: this.sessionId,
    };
  }

  onTokensChanged(listener: TokensListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emitTokens(tokens: RuntimeTokens | null): void {
    for (const listener of this.listeners) listener(tokens);
  }

  private async parseError(res: Response): Promise<ApiError> {
    let body: ApiErrorDTO | null = null;
    try {
      body = (await res.json()) as ApiErrorDTO;
    } catch {
      /* non-JSON error */
    }
    const code = body?.error?.code ?? "HTTP_ERROR";
    const message = body?.error?.message ?? res.statusText ?? "Request failed";
    const field = body?.error?.field;
    const details =
      body?.error?.fields !== undefined
        ? { fields: body.error.fields, field, details: body.error.details }
        : field
          ? { field, details: body?.error?.details }
          : body?.error?.details;
    return new ApiError(res.status, code, message, details);
  }

  private async doFetch(path: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers);
    const body = init.body;
    const hasJsonBody = body !== undefined && body !== null && typeof body === "string";

    if (hasJsonBody) {
      headers.set("Content-Type", "application/json");
    }

    if (this.accessToken) headers.set("Authorization", `Bearer ${this.accessToken}`);
    if (this.sessionId) headers.set("x-session-id", this.sessionId);
    headers.set("x-client-version", config.clientVersion);
    headers.set("x-client-platform", config.clientPlatform);
    headers.set("x-client-channel", config.clientChannel);
    headers.set("x-api-contract-version", String(config.apiContractVersion));
    headers.set("x-local-data-schema-version", String(config.localDataSchemaVersion));
    headers.set("x-client-capabilities", config.clientCapabilities.join(","));
    return fetch(`${config.apiBase}${path}`, {
      ...init,
      headers,
      signal: init.signal ?? AbortSignal.timeout(30_000),
    });
  }

  /** Ask the main-process vault to rotate the refresh credential. */
  async refreshSession(): Promise<boolean> {
    return this.refreshAccessToken();
  }

  private async refreshAccessToken(): Promise<boolean> {
    if (!this.refreshing) {
      this.refreshing = (async () => {
        try {
          const session = await window.orrbit.session.refresh();
          if (!session?.accessToken) {
            this.setTokens(null);
            this.emitTokens(null);
            return false;
          }
          const tokens = { accessToken: session.accessToken, sessionId: session.sessionId };
          this.setTokens(tokens);
          this.emitTokens(tokens);
          return true;
        } finally {
          this.refreshing = null;
        }
      })();
    }
    return this.refreshing;
  }

  /**
   * Decides whether a request that got a 401 is worth one retry. A parallel request may
   * already have rotated the token, and a session restored while offline has no access
   * token yet: both recover without surfacing a "session expired" error.
   */
  private async recoverFromUnauthorized(sentToken: string | null): Promise<boolean> {
    if (this.accessToken && this.accessToken !== sentToken) return true;
    if (!this.accessToken && !this.sessionId) return false;
    return this.refreshAccessToken();
  }

  private async authRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("x-client-platform", "desktop");
    return this.request<T>(path, { ...init, headers });
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    try {
      const sentToken = this.accessToken;
      let res = await this.doFetch(path, init);

      if (res.status === 401 && (await this.recoverFromUnauthorized(sentToken))) {
        res = await this.doFetch(path, init);
      }

      if (!res.ok) throw await this.parseError(res);
      void import("./connection-manager.js").then(({ connectionManager }) => {
        connectionManager.notifyApiSuccess();
      });
      if (res.status === 204) return undefined as T;
      return (await res.json()) as T;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        // Caller cancelled the request — not a connectivity failure.
        throw error;
      }
      if (
        error instanceof TypeError ||
        (error instanceof DOMException && error.name === "TimeoutError") ||
        (error instanceof ApiError && error.status >= 500)
      ) {
        void import("./connection-manager.js").then(({ connectionManager }) => {
          connectionManager.notifyApiNetworkFailure({
            soft: error instanceof ApiError && error.status >= 500 && error.status < 600,
          });
        });
      }
      throw error;
    }
  }

  // ----------------------------- Auth ------------------------------------
  register(input: RegisterInput): Promise<AuthResultDTO> {
    return this.authRequest("/auth/register", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  login(input: LoginInput): Promise<AuthResultDTO> {
    return this.authRequest("/auth/login", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  login2fa(input: Login2faInput): Promise<AuthResultDTO> {
    return this.authRequest("/auth/login/2fa", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  usernameCheck(username: string, signal?: AbortSignal): Promise<UsernameCheckResult> {
    const params = new URLSearchParams({ username });
    return this.authRequest(`/auth/username/check?${params.toString()}`, { signal });
  }

  verifyEmail(token: string): Promise<{ user: UserDTO }> {
    return this.authRequest("/auth/email/verify", {
      method: "POST",
      body: JSON.stringify({ token }),
    });
  }

  setupTwoFactor(password: string): Promise<TwoFactorSetupResultDTO> {
    return this.authRequest<{ otpauthUri: string; secret: string }>("/auth/2fa/setup", {
      method: "POST",
      body: JSON.stringify({ password }),
    }).then((data) => ({
      otpauthUrl: data.otpauthUri,
      secret: data.secret,
    }));
  }

  verifyTwoFactor(code: string): Promise<TwoFactorVerifyResultDTO> {
    return this.authRequest<{ recoveryCodes: string[] }>("/auth/2fa/verify", {
      method: "POST",
      body: JSON.stringify({ code }),
    });
  }

  disableTwoFactor(input: { password: string; code: string }): Promise<void> {
    return this.authRequest<void>("/auth/2fa/disable", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  requestEmailChange(input: { newEmail: string; password: string }): Promise<void> {
    return this.authRequest<void>("/settings/email/change-request", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  confirmEmailChange(token: string): Promise<{ user: UserDTO }> {
    return this.authRequest<{ user: UserDTO }>("/settings/email/confirm", {
      method: "POST",
      body: JSON.stringify({ token }),
    });
  }

  resendVerificationEmail(email: string): Promise<void> {
    return this.authRequest<void>("/auth/email/resend-verification", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  }

  requestPasswordReset(email: string): Promise<{ deliveryAvailable: boolean }> {
    return this.authRequest("/auth/password-reset/request", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  }

  confirmPasswordReset(input: {
    token: string;
    password: string;
    passwordConfirm: string;
  }): Promise<void> {
    return this.authRequest("/auth/password-reset/confirm", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  getInvitationPreview(token: string): Promise<import("@orrbit/shared").InvitePreviewDTO> {
    return this.authRequest<{
      preview: import("@orrbit/shared").InvitePreviewDTO;
    }>(`/auth/invitations/${encodeURIComponent(token)}`).then((data) => data.preview);
  }

  acceptInvitation(token: string): Promise<{ workspaceId: string; alreadyMember: boolean }> {
    return this.request(`/invites/${encodeURIComponent(token)}/accept`, {
      method: "POST",
    });
  }

  changeUsername(input: ChangeUsernameInput): Promise<{ user: UserDTO }> {
    return this.authRequest<{ user: UserDTO }>("/settings/profile/username", {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  async logout(): Promise<void> {
    await window.orrbit.session.logout();
  }

  async me(signal?: AbortSignal): Promise<UserDTO> {
    const data = await this.request<{ user: UserDTO }>("/auth/me", { signal });
    return data.user;
  }

  async completeOnboarding(version: number): Promise<UserDTO> {
    const data = await this.request<{ user: UserDTO }>("/auth/onboarding/complete", {
      method: "POST",
      body: JSON.stringify({ version }),
    });
    return data.user;
  }

  // ---------------------------- Settings ---------------------------------
  async getProfile(): Promise<ProfileDTO> {
    const data = await this.request<{ profile: ProfileDTO }>("/settings/profile");
    return data.profile;
  }

  async updateProfile(input: UpdateProfileInput): Promise<ProfileDTO> {
    const data = await this.request<{ profile: ProfileDTO }>("/settings/profile", {
      method: "PATCH",
      body: JSON.stringify(input),
    });
    return data.profile;
  }

  async getUserPresence(): Promise<UserPresenceDTO> {
    const data = await this.request<{ presence: UserPresenceDTO }>("/users/me/presence");
    return data.presence;
  }

  async updateUserPresence(status: ManualPresenceStatus): Promise<UserPresenceDTO> {
    const data = await this.request<{ presence: UserPresenceDTO }>("/users/me/presence", {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
    return data.presence;
  }

  private async uploadRequest<T>(path: string, formData: FormData, method = "POST"): Promise<T> {
    const headers = new Headers();
    if (this.accessToken) headers.set("Authorization", `Bearer ${this.accessToken}`);
    if (this.sessionId) headers.set("x-session-id", this.sessionId);

    const sentToken = this.accessToken;
    let res = await fetch(`${config.apiBase}${path}`, { method, headers, body: formData });

    if (res.status === 401) {
      const refreshed = await this.recoverFromUnauthorized(sentToken);
      if (refreshed) {
        const retryHeaders = new Headers();
        if (this.accessToken) retryHeaders.set("Authorization", `Bearer ${this.accessToken}`);
        if (this.sessionId) retryHeaders.set("x-session-id", this.sessionId);
        res = await fetch(`${config.apiBase}${path}`, {
          method,
          headers: retryHeaders,
          body: formData,
        });
      }
    }

    if (!res.ok) throw await this.parseError(res);
    return (await res.json()) as T;
  }

  async uploadAvatar(file: File): Promise<ProfileDTO> {
    const formData = new FormData();
    formData.append("avatar", file);
    const data = await this.uploadRequest<{ profile: ProfileDTO }>("/settings/avatar", formData);
    return data.profile;
  }

  async removeAvatar(): Promise<ProfileDTO> {
    const data = await this.request<{ profile: ProfileDTO }>("/settings/avatar", {
      method: "DELETE",
    });
    return data.profile;
  }

  changePassword(input: ChangePasswordInput): Promise<void> {
    return this.request<void>("/settings/password", {
      method: "PUT",
      body: JSON.stringify(input),
    });
  }

  async getPreferences(): Promise<{
    version: number;
    preferences: Record<string, unknown>;
    updatedAt: string | null;
  }> {
    const data = await this.request<{
      preferences: {
        version: number;
        preferences: Record<string, unknown>;
        updatedAt: string | null;
      };
    }>("/settings/preferences");
    return data.preferences;
  }

  async updatePreferences(input: UpdatePreferencesInput): Promise<{
    version: number;
    preferences: Record<string, unknown>;
    updatedAt: string;
  }> {
    const data = await this.request<{
      preferences: {
        version: number;
        preferences: Record<string, unknown>;
        updatedAt: string;
      };
    }>("/settings/preferences", {
      method: "PUT",
      body: JSON.stringify(input),
    });
    return data.preferences;
  }

  async getNotificationPreferences(): Promise<NotificationPreferencesInput> {
    const data = await this.request<{ preferences: NotificationPreferencesInput }>(
      "/settings/notifications",
    );
    return data.preferences;
  }

  listNotifications(
    query: {
      cursor?: string;
      limit?: number;
      tab?: "all" | "mentions" | "conversations" | "messages" | "calls" | "invites" | "other";
      unreadOnly?: boolean;
    } = {},
  ): Promise<{ notifications: NotificationDTO[]; nextCursor: string | null }> {
    const params = new URLSearchParams();
    if (query.cursor) params.set("cursor", query.cursor);
    if (query.limit) params.set("limit", String(query.limit));
    if (query.tab) params.set("tab", query.tab);
    if (query.unreadOnly) params.set("unreadOnly", "true");
    const qs = params.toString();
    return this.request(`/notifications${qs ? `?${qs}` : ""}`);
  }

  async getUnreadSummary(): Promise<UnreadSummaryDTO> {
    const data = await this.request<{ summary: UnreadSummaryDTO }>("/notifications/unread-summary");
    return data.summary;
  }

  async markNotificationsRead(input: {
    notificationIds?: string[];
    all?: boolean;
  }): Promise<UnreadSummaryDTO> {
    const data = await this.request<{ summary: UnreadSummaryDTO }>("/notifications/read", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return data.summary;
  }

  async markAllNotificationsRead(): Promise<UnreadSummaryDTO> {
    const data = await this.request<{ summary: UnreadSummaryDTO }>("/notifications/read-all", {
      method: "POST",
      body: JSON.stringify({}),
    });
    return data.summary;
  }

  async dismissNotification(notificationId: string): Promise<void> {
    await this.request(`/notifications/${notificationId}/dismiss`, { method: "POST" });
  }

  async clearReadNotifications(): Promise<number> {
    const data = await this.request<{ cleared: number }>("/notifications/clear-read", {
      method: "POST",
    });
    return data.cleared;
  }

  async markChannelRead(channelId: string, lastReadMessageId?: string): Promise<UnreadSummaryDTO> {
    const data = await this.request<{ summary: UnreadSummaryDTO }>(`/channels/${channelId}/read`, {
      method: "POST",
      body: JSON.stringify(lastReadMessageId ? { lastReadMessageId } : {}),
    });
    return data.summary;
  }

  async muteChannel(channelId: string, minutes: number | null): Promise<void> {
    await this.request(`/channels/${channelId}/mute`, {
      method: "POST",
      body: JSON.stringify({ minutes }),
    });
  }

  async unmuteChannel(channelId: string): Promise<void> {
    await this.request(`/channels/${channelId}/mute`, { method: "DELETE" });
  }

  async muteWorkspace(workspaceId: string, minutes: number | null): Promise<void> {
    await this.request(`/workspaces/${workspaceId}/mute`, {
      method: "POST",
      body: JSON.stringify({ minutes }),
    });
  }

  async unmuteWorkspace(workspaceId: string): Promise<void> {
    await this.request(`/workspaces/${workspaceId}/mute`, { method: "DELETE" });
  }

  async updateNotificationPreferences(
    input: NotificationPreferencesInput,
  ): Promise<NotificationPreferencesInput> {
    const data = await this.request<{ preferences: NotificationPreferencesInput }>(
      "/settings/notifications",
      { method: "PUT", body: JSON.stringify(input) },
    );
    return data.preferences;
  }

  async listSessions(): Promise<UserSessionDTO[]> {
    const data = await this.request<{ sessions: UserSessionDTO[] }>("/settings/sessions");
    return data.sessions;
  }

  async updateSession(sessionId: string, input: UpdateSessionInput): Promise<UserSessionDTO> {
    const data = await this.request<{ session: UserSessionDTO }>(
      `/settings/sessions/${sessionId}`,
      { method: "PATCH", body: JSON.stringify(input) },
    );
    return data.session;
  }

  revokeSession(sessionId: string): Promise<void> {
    return this.request<void>(`/settings/sessions/${sessionId}`, { method: "DELETE" });
  }

  async revokeOtherSessions(keepSessionId?: string): Promise<number> {
    const data = await this.request<{ revokedCount: number }>("/settings/sessions/revoke-others", {
      method: "POST",
      body: JSON.stringify(keepSessionId ? { keepSessionId } : {}),
    });
    return data.revokedCount;
  }

  listCryptographicDevices(): Promise<CryptographicDeviceDirectoryDTO> {
    return this.request("/e2ee/devices");
  }

  registerFoundationCryptographicDevice(input: {
    displayName: string;
    platform: string;
  }): Promise<CryptographicDeviceDirectoryDTO> {
    return this.request("/e2ee/devices", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  revokeCryptographicDevice(deviceId: string): Promise<CryptographicDeviceDirectoryDTO> {
    return this.request(`/e2ee/devices/${deviceId}/revoke`, {
      method: "POST",
    });
  }

  disableAccount(password: string): Promise<void> {
    return this.request<void>("/settings/account/disable", {
      method: "POST",
      body: JSON.stringify({ password }),
    });
  }

  deleteAccount(input: RequestAccountDeletionInput): Promise<{
    job: LifecycleJobDTO;
    trackingToken: string | null;
    cancellationAvailableUntil: string | null;
  }> {
    return this.request("/settings/account", {
      method: "DELETE",
      body: JSON.stringify(input),
    });
  }

  getAccountActivity(query: { cursor?: string; limit?: number; action?: string } = {}): Promise<{
    events: AuditEventDTO[];
    nextCursor: string | null;
  }> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    const suffix = params.size ? `?${params.toString()}` : "";
    return this.request(`/settings/activity${suffix}`);
  }

  async requestDataExport(input: ExportSectionsInput): Promise<DataExportJobDTO> {
    const data = await this.request<{ job: DataExportJobDTO }>("/settings/exports", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return data.job;
  }

  async listDataExports(): Promise<DataExportJobDTO[]> {
    const data = await this.request<{ jobs: DataExportJobDTO[] }>("/settings/exports");
    return data.jobs;
  }

  async getDataExport(exportId: string): Promise<DataExportJobDTO> {
    const data = await this.request<{ job: DataExportJobDTO }>(`/settings/exports/${exportId}`);
    return data.job;
  }

  async downloadDataExport(exportId: string): Promise<Record<string, unknown>> {
    const { token } = await this.request<{ token: string }>(
      `/settings/exports/${exportId}/download-token`,
      { method: "POST" },
    );
    return this.request(
      `/settings/exports/${exportId}/download?token=${encodeURIComponent(token)}`,
    );
  }

  async getSettingsCapabilities(): Promise<SettingsCapabilitiesDTO> {
    const data = await this.request<{ capabilities: SettingsCapabilitiesDTO }>(
      "/settings/capabilities",
    );
    return data.capabilities;
  }

  // --------------------------- Workspaces --------------------------------
  async listWorkspaces(): Promise<WorkspaceDTO[]> {
    const data = await this.request<{ workspaces: WorkspaceDTO[] }>("/workspaces");
    return data.workspaces;
  }

  async createWorkspace(input: CreateWorkspaceInput): Promise<WorkspaceDTO> {
    const data = await this.request<{ workspace: WorkspaceDTO }>("/workspaces", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return data.workspace;
  }

  async getWorkspace(workspaceId: string): Promise<WorkspaceDTO> {
    const data = await this.request<{ workspace: WorkspaceDTO }>(`/workspaces/${workspaceId}`);
    return data.workspace;
  }

  async updateWorkspace(workspaceId: string, input: UpdateWorkspaceInput): Promise<WorkspaceDTO> {
    const data = await this.request<{ workspace: WorkspaceDTO }>(`/workspaces/${workspaceId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
    return data.workspace;
  }

  async updateWorkspaceFeatures(
    workspaceId: string,
    input: UpdateWorkspaceFeaturesInput,
  ): Promise<WorkspaceDTO> {
    const data = await this.request<{ workspace: WorkspaceDTO }>(
      `/workspaces/${workspaceId}/features`,
      { method: "PATCH", body: JSON.stringify(input) },
    );
    return data.workspace;
  }

  deleteWorkspace(
    workspaceId: string,
    input: RequestWorkspaceDeletionInput,
  ): Promise<{ job: LifecycleJobDTO }> {
    return this.request(`/workspaces/${workspaceId}`, {
      method: "DELETE",
      body: JSON.stringify(input),
    });
  }

  cancelAccountDeletion(identifier: string, password: string): Promise<void> {
    return this.authRequest<void>("/auth/account-deletion/cancel", {
      method: "POST",
      body: JSON.stringify({ identifier, password }),
    });
  }

  transferWorkspaceOwnership(
    workspaceId: string,
    input: TransferWorkspaceOwnershipInput,
  ): Promise<void> {
    return this.request<void>(`/workspaces/${workspaceId}/ownership/transfer`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  cancelWorkspaceDeletion(workspaceId: string, password: string): Promise<void> {
    return this.request<void>(`/workspaces/${workspaceId}/deletion/cancel`, {
      method: "POST",
      body: JSON.stringify({ password }),
    });
  }

  async uploadWorkspaceIcon(workspaceId: string, file: File): Promise<WorkspaceDTO> {
    const formData = new FormData();
    formData.append("icon", file);
    const data = await this.uploadRequest<{ workspace: WorkspaceDTO }>(
      `/workspaces/${workspaceId}/icon`,
      formData,
    );
    return data.workspace;
  }

  async removeWorkspaceIcon(workspaceId: string): Promise<WorkspaceDTO> {
    const data = await this.request<{ workspace: WorkspaceDTO }>(
      `/workspaces/${workspaceId}/icon`,
      { method: "DELETE" },
    );
    return data.workspace;
  }

  listWorkspaceInvites(workspaceId: string): Promise<WorkspaceInviteDTO[]> {
    return this.request<{ invites: WorkspaceInviteDTO[] }>(
      `/workspaces/${workspaceId}/invites`,
    ).then((data) => data.invites);
  }

  createWorkspaceInvite(
    workspaceId: string,
    input: CreateWorkspaceInviteInput,
  ): Promise<WorkspaceInviteDTO> {
    return this.request<{ invite: WorkspaceInviteDTO }>(`/workspaces/${workspaceId}/invites`, {
      method: "POST",
      body: JSON.stringify(input),
    }).then((data) => data.invite);
  }

  revokeWorkspaceInvite(workspaceId: string, inviteId: string): Promise<void> {
    return this.request<void>(`/workspaces/${workspaceId}/invites/${inviteId}`, {
      method: "DELETE",
    });
  }

  listMyMentions(workspaceId: string): Promise<MessageDTO[]> {
    return this.request<{ messages: MessageDTO[] }>(`/workspaces/${workspaceId}/mentions`).then(
      (data) => data.messages,
    );
  }

  async updateChannel(channelId: string, input: UpdateChannelInput): Promise<ChannelDTO> {
    const data = await this.request<{ channel: ChannelDTO }>(`/channels/${channelId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
    return data.channel;
  }

  deleteChannel(channelId: string): Promise<void> {
    return this.request<void>(`/channels/${channelId}`, { method: "DELETE" });
  }

  async updateMyWorkspaceProfile(
    workspaceId: string,
    displayName: string | null,
  ): Promise<import("@orrbit/shared").WorkspaceMemberDTO> {
    const data = await this.request<{ member: import("@orrbit/shared").WorkspaceMemberDTO }>(
      `/workspaces/${workspaceId}/members/me/profile`,
      { method: "PATCH", body: JSON.stringify({ displayName }) },
    );
    return data.member;
  }

  async listWorkspaceLabels(workspaceId: string): Promise<LabelDTO[]> {
    const data = await this.request<{ labels: LabelDTO[] }>(`/workspaces/${workspaceId}/labels`);
    return data.labels;
  }

  async listWorkspaceTeams(workspaceId: string): Promise<TeamDTO[]> {
    const data = await this.request<{ teams: TeamDTO[] }>(`/workspaces/${workspaceId}/teams`);
    return data.teams;
  }

  // -------------------------- Conversations ------------------------------
  listConversations(query: ListConversationsQuery): Promise<ConversationPageDTO> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    return this.request<ConversationPageDTO>(`/conversations?${params.toString()}`);
  }

  async createConversation(input: CreateConversationInput): Promise<ConversationDTO> {
    const data = await this.request<{ conversation: ConversationDTO }>("/conversations", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return data.conversation;
  }

  getConversation(
    conversationId: string,
    query: Partial<ListConversationMessagesQuery> = {},
  ): Promise<{ conversation: ConversationDTO; messagePage: ConversationMessagePageDTO }> {
    const params = new URLSearchParams();
    if (query.before) params.set("before", query.before);
    if (query.limit) params.set("limit", String(query.limit));
    const qs = params.toString();
    return this.request(`/conversations/${conversationId}${qs ? `?${qs}` : ""}`);
  }

  async listConversationMessages(
    conversationId: string,
    query: Partial<ListConversationMessagesQuery> = {},
  ): Promise<ConversationMessagePageDTO> {
    const data = await this.getConversation(conversationId, query);
    return data.messagePage;
  }

  async updateConversation(
    conversationId: string,
    input: UpdateConversationInput,
  ): Promise<ConversationDTO> {
    const data = await this.request<{ conversation: ConversationDTO }>(
      `/conversations/${conversationId}`,
      { method: "PATCH", body: JSON.stringify(input) },
    );
    return data.conversation;
  }

  async createConversationMessage(
    conversationId: string,
    input: CreateConversationMessageInput,
  ): Promise<ConversationMessageDTO> {
    const data = await this.request<{ message: ConversationMessageDTO }>(
      `/conversations/${conversationId}/messages`,
      { method: "POST", body: JSON.stringify(input) },
    );
    return data.message;
  }

  async assignConversation(
    conversationId: string,
    input: AssignConversationInput,
  ): Promise<ConversationDTO> {
    return this.patchConversationWorkflow(conversationId, "assign", input);
  }

  async updateConversationStatus(
    conversationId: string,
    input: UpdateConversationStatusInput,
  ): Promise<ConversationDTO> {
    return this.patchConversationWorkflow(conversationId, "status", input);
  }

  async updateConversationPriority(
    conversationId: string,
    input: UpdateConversationPriorityInput,
  ): Promise<ConversationDTO> {
    return this.patchConversationWorkflow(conversationId, "priority", input);
  }

  async addConversationLabel(
    conversationId: string,
    input: AddConversationLabelInput,
  ): Promise<ConversationDTO> {
    const data = await this.request<{ conversation: ConversationDTO }>(
      `/conversations/${conversationId}/labels`,
      { method: "POST", body: JSON.stringify(input) },
    );
    return data.conversation;
  }

  async removeConversationLabel(conversationId: string, labelId: string): Promise<ConversationDTO> {
    const data = await this.request<{ conversation: ConversationDTO }>(
      `/conversations/${conversationId}/labels/${labelId}`,
      { method: "DELETE" },
    );
    return data.conversation;
  }

  private async patchConversationWorkflow(
    conversationId: string,
    action: "assign" | "status" | "priority",
    input:
      | AssignConversationInput
      | UpdateConversationStatusInput
      | UpdateConversationPriorityInput,
  ): Promise<ConversationDTO> {
    const data = await this.request<{ conversation: ConversationDTO }>(
      `/conversations/${conversationId}/${action}`,
      { method: "PATCH", body: JSON.stringify(input) },
    );
    return data.conversation;
  }

  // ---------------------------- Channels ---------------------------------
  async listChannels(workspaceId: string): Promise<ChannelDTO[]> {
    const data = await this.request<{ channels: ChannelDTO[] }>(
      `/workspaces/${workspaceId}/channels`,
    );
    return data.channels;
  }

  async createChannel(workspaceId: string, input: CreateChannelInput): Promise<ChannelDTO> {
    const data = await this.request<{ channel: ChannelDTO }>(
      `/workspaces/${workspaceId}/channels`,
      { method: "POST", body: JSON.stringify(input) },
    );
    return data.channel;
  }

  joinVoiceChannel(channelId: string): Promise<VoiceJoinDTO> {
    return this.request(`/voice/channels/${channelId}/join`, { method: "POST" });
  }

  getVoiceChannelPresence(channelId: string): Promise<VoiceChannelPresenceDTO> {
    return this.request(`/voice/channels/${channelId}/presence`);
  }

  getWorkspaceVoicePresence(workspaceId: string): Promise<{ channels: VoiceChannelPresenceDTO[] }> {
    return this.request(`/workspaces/${workspaceId}/voice-presence`);
  }

  moderateVoiceChannel(
    channelId: string,
    input: VoiceModerationInput,
  ): Promise<VoiceModerationResultDTO> {
    return this.request(`/voice/channels/${channelId}/moderate`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  startVoiceCall(conversationId: string, mode: VoiceCallMode): Promise<VoiceCallDTO> {
    return this.request(`/voice/dm/${conversationId}/calls`, {
      method: "POST",
      body: JSON.stringify({ mode }),
    });
  }

  listVoiceCalls(conversationId: string): Promise<VoiceCallDTO[]> {
    return this.request<{ calls: VoiceCallDTO[] }>(`/voice/dm/${conversationId}/calls`).then(
      (data) => data.calls,
    );
  }

  getVoiceCall(callId: string): Promise<VoiceCallDTO> {
    return this.request(`/voice/calls/${callId}`);
  }

  acceptVoiceCall(callId: string): Promise<VoiceCallDTO> {
    return this.request(`/voice/calls/${callId}/accept`, { method: "POST" });
  }

  declineVoiceCall(callId: string): Promise<VoiceCallDTO> {
    return this.request(`/voice/calls/${callId}/decline`, { method: "POST" });
  }

  joinVoiceCall(callId: string): Promise<VoiceJoinDTO> {
    return this.request(`/voice/calls/${callId}/join`, { method: "POST" });
  }

  leaveVoiceCall(callId: string): Promise<VoiceCallDTO> {
    return this.request(`/voice/calls/${callId}/leave`, { method: "POST" });
  }

  endVoiceCall(callId: string): Promise<VoiceCallDTO> {
    return this.request(`/voice/calls/${callId}/end`, { method: "POST" });
  }

  async getChannel(channelId: string): Promise<ChannelDTO> {
    const data = await this.request<{ channel: ChannelDTO }>(`/channels/${channelId}`);
    return data.channel;
  }

  // ---------------------------- Messages ---------------------------------
  listMessages(channelId: string, query: Partial<ListMessagesQuery> = {}): Promise<MessagePageDTO> {
    const params = new URLSearchParams();
    if (query.before) params.set("before", query.before);
    if (query.after) params.set("after", query.after);
    if (query.around) params.set("around", query.around);
    if (query.limit) params.set("limit", String(query.limit));
    if (query.search) params.set("search", query.search);
    const qs = params.toString();
    return this.request<MessagePageDTO>(`/channels/${channelId}/messages${qs ? `?${qs}` : ""}`);
  }

  async createMessage(channelId: string, input: CreateMessageInput): Promise<MessageDTO> {
    const data = await this.request<{ message: MessageDTO }>(`/channels/${channelId}/messages`, {
      method: "POST",
      body: JSON.stringify(input),
    });
    return data.message;
  }

  async updateMessage(
    messageId: string,
    content: string,
    expectedVersion: number,
  ): Promise<MessageDTO> {
    const data = await this.request<{ message: MessageDTO }>(`/messages/${messageId}`, {
      method: "PATCH",
      body: JSON.stringify({ content, expectedVersion }),
    });
    return data.message;
  }

  deleteMessage(messageId: string): Promise<void> {
    return this.request<void>(`/messages/${messageId}`, { method: "DELETE" });
  }

  listMessageRevisions(
    messageId: string,
  ): Promise<{ revisions: import("@orrbit/shared").MessageRevisionDTO[] }> {
    return this.request(`/messages/${messageId}/revisions`);
  }

  forwardChannelMessages(
    input: import("@orrbit/shared").ForwardChannelMessagesInput,
  ): Promise<{ messages: MessageDTO[] }> {
    return this.request("/messages/forward", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  pinChannelMessage(messageId: string): Promise<import("@orrbit/shared").ChannelPinnedMessageDTO> {
    return this.request(`/messages/${messageId}/pin`, { method: "POST" });
  }

  unpinChannelMessage(messageId: string): Promise<void> {
    return this.request(`/messages/${messageId}/pin`, { method: "DELETE" });
  }

  listChannelPins(
    channelId: string,
  ): Promise<{ pins: import("@orrbit/shared").ChannelPinnedMessageDTO[] }> {
    return this.request(`/channels/${channelId}/pins`);
  }

  saveChannelMessage(
    messageId: string,
    note?: string,
  ): Promise<import("@orrbit/shared").ChannelSavedMessageDTO> {
    return this.request(`/messages/${messageId}/save`, {
      method: "POST",
      body: JSON.stringify({ note }),
    });
  }

  unsaveChannelMessage(messageId: string): Promise<void> {
    return this.request(`/messages/${messageId}/save`, { method: "DELETE" });
  }

  listSavedChannelMessages(): Promise<{
    saved: import("@orrbit/shared").ChannelSavedMessageDTO[];
  }> {
    return this.request("/messages/saved");
  }

  listThreadReplies(
    messageId: string,
    query: Partial<import("@orrbit/shared").ListThreadRepliesQuery> = {},
  ): Promise<MessagePageDTO> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    const suffix = params.size ? `?${params.toString()}` : "";
    return this.request(`/messages/${messageId}/replies${suffix}`);
  }

  getThreadRootMessage(messageId: string): Promise<{ message: MessageDTO }> {
    return this.request(`/messages/${messageId}/thread`);
  }

  toggleMessageReaction(
    messageId: string,
    emoji: string,
  ): Promise<{ reactions: import("@orrbit/shared").ReactionSummaryDTO[] }> {
    return this.request(`/messages/${messageId}/reactions`, {
      method: "POST",
      body: JSON.stringify({ emoji }),
    });
  }

  getUserEmojiUsage(): Promise<{ usage: import("@orrbit/shared").UserEmojiUsageDTO[] }> {
    return this.request("/users/me/emoji-usage");
  }

  // ---------------------- Workspace administration -----------------------
  listWorkspaceMembers(
    workspaceId: string,
    query: { search?: string; role?: string; cursor?: string; limit?: number } = {},
  ): Promise<{
    members: import("@orrbit/shared").WorkspaceMemberDTO[];
    nextCursor: string | null;
  }> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== "") params.set(key, String(value));
    }
    const suffix = params.size ? `?${params.toString()}` : "";
    return this.request(`/workspaces/${workspaceId}/members${suffix}`);
  }

  addWorkspaceMember(
    workspaceId: string,
    input: import("@orrbit/shared").AddWorkspaceMemberInput,
  ): Promise<import("@orrbit/shared").WorkspaceMemberDTO> {
    return this.request<{ member: import("@orrbit/shared").WorkspaceMemberDTO }>(
      `/workspaces/${workspaceId}/members`,
      { method: "POST", body: JSON.stringify(input) },
    ).then((data) => data.member);
  }

  updateWorkspaceMember(
    workspaceId: string,
    memberId: string,
    input: import("@orrbit/shared").UpdateWorkspaceMemberInput,
  ): Promise<import("@orrbit/shared").WorkspaceMemberDTO> {
    return this.request<{ member: import("@orrbit/shared").WorkspaceMemberDTO }>(
      `/workspaces/${workspaceId}/members/${memberId}`,
      { method: "PATCH", body: JSON.stringify(input) },
    ).then((data) => data.member);
  }

  removeWorkspaceMember(workspaceId: string, memberId: string): Promise<void> {
    return this.request<void>(`/workspaces/${workspaceId}/members/${memberId}`, {
      method: "DELETE",
    });
  }

  leaveWorkspace(workspaceId: string): Promise<void> {
    return this.request<void>(`/workspaces/${workspaceId}/leave`, { method: "POST" });
  }

  listWorkspaceRoles(
    workspaceId: string,
  ): Promise<import("@orrbit/shared").WorkspaceRoleDefinitionDTO[]> {
    return this.request<{ roles: import("@orrbit/shared").WorkspaceRoleDefinitionDTO[] }>(
      `/workspaces/${workspaceId}/roles`,
    ).then((data) => data.roles);
  }

  createWorkspaceRole(
    workspaceId: string,
    input: import("@orrbit/shared").CreateWorkspaceRoleInput,
  ): Promise<import("@orrbit/shared").WorkspaceRoleDefinitionDTO> {
    return this.request<{ role: import("@orrbit/shared").WorkspaceRoleDefinitionDTO }>(
      `/workspaces/${workspaceId}/roles`,
      { method: "POST", body: JSON.stringify(input) },
    ).then((data) => data.role);
  }

  updateWorkspaceRole(
    workspaceId: string,
    roleId: string,
    input: import("@orrbit/shared").UpdateWorkspaceRoleInput,
  ): Promise<import("@orrbit/shared").WorkspaceRoleDefinitionDTO> {
    return this.request<{ role: import("@orrbit/shared").WorkspaceRoleDefinitionDTO }>(
      `/workspaces/${workspaceId}/roles/${roleId}`,
      { method: "PATCH", body: JSON.stringify(input) },
    ).then((data) => data.role);
  }

  deleteWorkspaceRole(workspaceId: string, roleId: string): Promise<void> {
    return this.request<void>(`/workspaces/${workspaceId}/roles/${roleId}`, {
      method: "DELETE",
    });
  }

  getWorkspaceActivity(
    workspaceId: string,
    query: { cursor?: string; limit?: number; action?: string } = {},
  ): Promise<{ events: import("@orrbit/shared").AuditEventDTO[]; nextCursor: string | null }> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    const suffix = params.size ? `?${params.toString()}` : "";
    return this.request(`/workspaces/${workspaceId}/activity${suffix}`);
  }

  getWorkspaceCapabilities(workspaceId: string): Promise<Record<string, unknown>> {
    return this.request<{ capabilities: Record<string, unknown> }>(
      `/workspaces/${workspaceId}/capabilities`,
    ).then((data) => data.capabilities);
  }

  fetchLinkPreview(url: string): Promise<import("@orrbit/shared").LinkPreviewDTO> {
    return this.request("/links/preview", {
      method: "POST",
      body: JSON.stringify({ url }),
    });
  }

  searchWorkspace(
    workspaceId: string,
    query: import("@orrbit/shared").WorkspaceSearchQuery,
  ): Promise<import("@orrbit/shared").WorkspaceSearchResultDTO> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== "") {
        params.set(key, String(value));
      }
    }
    const suffix = params.size ? `?${params.toString()}` : "";
    return this.request(`/workspaces/${workspaceId}/search${suffix}`);
  }

  searchGifs(
    workspaceId: string,
    query: { q?: string; cursor?: string; limit?: number } = {},
  ): Promise<import("@orrbit/shared").GifSearchResultDTO> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    const suffix = params.size ? `?${params.toString()}` : "";
    return this.request(`/workspaces/${workspaceId}/gifs/search${suffix}`);
  }

  trendingGifs(
    workspaceId: string,
    query: { cursor?: string; limit?: number } = {},
  ): Promise<import("@orrbit/shared").GifSearchResultDTO> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    const suffix = params.size ? `?${params.toString()}` : "";
    return this.request(`/workspaces/${workspaceId}/gifs/trending${suffix}`);
  }

  getWorkspaceGifSettings(
    workspaceId: string,
  ): Promise<{ settings: import("@orrbit/shared").WorkspaceGifSettingsDTO }> {
    return this.request(`/workspaces/${workspaceId}/gif-settings`);
  }

  updateWorkspaceGifSettings(
    workspaceId: string,
    input: import("@orrbit/shared").UpdateWorkspaceGifSettingsInput,
  ): Promise<{ settings: import("@orrbit/shared").WorkspaceGifSettingsDTO }> {
    return this.request(`/workspaces/${workspaceId}/gif-settings`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  testWorkspaceGifProvider(workspaceId: string): Promise<{ ok: boolean; message: string }> {
    return this.request(`/workspaces/${workspaceId}/gif-settings/test`, { method: "POST" });
  }

  listOutgoingWebhooks(workspaceId: string): Promise<{ webhooks: OutgoingWebhookDTO[] }> {
    return this.request(`/workspaces/${workspaceId}/outgoing-webhooks`);
  }

  createOutgoingWebhook(
    workspaceId: string,
    input: {
      provider: OutgoingWebhookDTO["provider"];
      name: string;
      url: string;
      events: OutgoingWebhookDTO["events"];
      enabled?: boolean;
    },
  ): Promise<{ webhook: OutgoingWebhookDTO }> {
    return this.request(`/workspaces/${workspaceId}/outgoing-webhooks`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  deleteOutgoingWebhook(workspaceId: string, webhookId: string): Promise<void> {
    return this.request(`/workspaces/${workspaceId}/outgoing-webhooks/${webhookId}`, {
      method: "DELETE",
    });
  }

  testOutgoingWebhook(
    workspaceId: string,
    webhookId: string,
  ): Promise<{ ok: boolean; message: string }> {
    return this.request(`/workspaces/${workspaceId}/outgoing-webhooks/${webhookId}/test`, {
      method: "POST",
    });
  }

  announceOutgoingWebhook(
    workspaceId: string,
    webhookId: string,
  ): Promise<{ ok: boolean; message: string }> {
    return this.request(`/workspaces/${workspaceId}/outgoing-webhooks/${webhookId}/announce`, {
      method: "POST",
    });
  }

  removeWorkspaceGifProviderKey(
    workspaceId: string,
  ): Promise<{ settings: import("@orrbit/shared").WorkspaceGifSettingsDTO }> {
    return this.request(`/workspaces/${workspaceId}/gif-settings/provider-key`, {
      method: "DELETE",
    });
  }

  listWorkspaceGifs(
    workspaceId: string,
    query: { q?: string; cursor?: string; limit?: number } = {},
  ): Promise<import("@orrbit/shared").WorkspaceGifPageDTO> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    const suffix = params.size ? `?${params.toString()}` : "";
    return this.request(`/workspaces/${workspaceId}/gifs${suffix}`);
  }

  uploadWorkspaceGif(
    workspaceId: string,
    file: File,
  ): Promise<{ item: import("@orrbit/shared").WorkspaceGifDTO }> {
    const formData = new FormData();
    formData.append("file", file);
    return this.uploadRequest(`/workspaces/${workspaceId}/gifs`, formData);
  }

  listGifFavorites(
    workspaceId: string,
  ): Promise<{ favorites: import("@orrbit/shared").GifFavoriteDTO[] }> {
    return this.request(`/workspaces/${workspaceId}/gifs/favorites`);
  }

  addGifFavorite(
    workspaceId: string,
    input: import("@orrbit/shared").GifFavoriteInput,
  ): Promise<{ favorite: import("@orrbit/shared").GifFavoriteDTO }> {
    return this.request(`/workspaces/${workspaceId}/gifs/favorites`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  listRecentGifs(
    workspaceId: string,
  ): Promise<{ recent: import("@orrbit/shared").GifRecentDTO[] }> {
    return this.request(`/workspaces/${workspaceId}/gifs/recent`);
  }

  async fetchAuthenticatedBlobUrl(url: string): Promise<string> {
    const apiPath = url.startsWith(config.apiBase)
      ? url.slice(config.apiBase.length)
      : url.startsWith(`${config.apiUrl}/api`)
        ? url.slice(`${config.apiUrl}/api`.length)
        : null;
    if (!apiPath) return url;

    const sentToken = this.accessToken;
    let res = await this.doFetch(apiPath, { method: "GET" });
    if (res.status === 401 && (await this.recoverFromUnauthorized(sentToken))) {
      res = await this.doFetch(apiPath, { method: "GET" });
    }
    if (!res.ok) throw await this.parseError(res);
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  }

  sendGifMessage(
    channelId: string,
    input: import("@orrbit/shared").CreateGifMessageInput,
  ): Promise<{ message: import("@orrbit/shared").MessageDTO }> {
    return this.request(`/channels/${channelId}/messages/gif`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  getSystemVersion(): Promise<{ version: InstalledVersionDTO }> {
    return this.request("/system/version");
  }

  getUpdateAccess(): Promise<{ allowed: boolean; serviceAvailable: boolean }> {
    return this.request("/updates/access");
  }

  getUpdateConfig(): Promise<{ config: UpdateConfigDTO }> {
    return this.request("/updates/config");
  }

  updateReleaseChannel(channel: UpdateConfigDTO["channel"]): Promise<{ config: UpdateConfigDTO }> {
    return this.request("/updates/config/channel", {
      method: "PATCH",
      body: JSON.stringify({ channel }),
    });
  }

  getUpdateAvailability(): Promise<UpdateAvailabilityDTO> {
    return this.request("/updates/availability");
  }

  checkForUpdates(force = false): Promise<UpdateAvailabilityDTO> {
    const suffix = force ? "?force=true" : "";
    return this.request(`/updates/check${suffix}`, { method: "POST" });
  }

  getUpdateOperation(): Promise<{ operation: UpdateProgressDTO }> {
    return this.request("/updates/operation");
  }

  installUpdate(
    targetVersion: string,
    channel?: UpdateConfigDTO["channel"],
  ): Promise<{ operation: UpdateProgressDTO }> {
    return this.request("/updates/install", {
      method: "POST",
      body: JSON.stringify({ targetVersion, channel }),
    });
  }

  cancelUpdate(operationId: string): Promise<{ operation: UpdateProgressDTO }> {
    return this.request("/updates/cancel", {
      method: "POST",
      body: JSON.stringify({ operationId }),
    });
  }

  private installationHeaders(token?: string | null): HeadersInit {
    const headers = new Headers();
    headers.set("x-client-platform", "desktop");
    if (token) headers.set("x-installation-session", token);
    return headers;
  }

  getInstallationStatus(): Promise<InstallationStatusDTO> {
    return this.request<{ status: InstallationStatusDTO }>("/installation/status").then(
      (res) => res.status,
    );
  }

  getInstallationProgress(): Promise<InstallationProgressDTO> {
    return this.request<{ progress: InstallationProgressDTO }>("/installation/progress").then(
      (res) => res.progress,
    );
  }

  startInstallation(): Promise<InstallationStatusDTO> {
    return this.request<{ status: InstallationStatusDTO }>("/installation/start", {
      method: "POST",
    }).then((res) => res.status);
  }

  saveInstallationLanguage(language: string): Promise<InstallationStatusDTO> {
    return this.request<{ status: InstallationStatusDTO }>("/installation/language", {
      method: "PUT",
      body: JSON.stringify({ language }),
    }).then((res) => res.status);
  }

  goBackInstallation(installationToken?: string | null): Promise<InstallationStatusDTO> {
    return this.request<{ status: InstallationStatusDTO }>("/installation/back", {
      method: "POST",
      headers: this.installationHeaders(installationToken),
    }).then((res) => res.status);
  }

  createInstallationAdministrator(input: {
    username: string;
    displayName: string;
    email: string;
    password: string;
    passwordConfirm: string;
  }): Promise<{ result: InstallationAdministratorResultDTO }> {
    return this.request("/installation/administrator", {
      method: "POST",
      headers: this.installationHeaders(),
      body: JSON.stringify(input),
    });
  }

  saveInstallationInstance(
    input: Record<string, unknown>,
    installationToken?: string | null,
  ): Promise<InstallationStatusDTO> {
    return this.request<{ status: InstallationStatusDTO }>("/installation/instance", {
      method: "PUT",
      headers: this.installationHeaders(installationToken),
      body: JSON.stringify(input),
    }).then((res) => res.status);
  }

  getInstallationStorageOptions(installationToken?: string | null): Promise<StorageOptionDTO[]> {
    return this.request<{ options: StorageOptionDTO[] }>("/installation/storage/options", {
      headers: this.installationHeaders(installationToken),
    }).then((res) => res.options);
  }

  saveInstallationStorage(
    input: { mode: string; customPath?: string },
    installationToken?: string | null,
  ): Promise<InstallationStatusDTO> {
    return this.request<{ status: InstallationStatusDTO }>("/installation/storage", {
      method: "PUT",
      headers: this.installationHeaders(installationToken),
      body: JSON.stringify(input),
    }).then((res) => res.status);
  }

  getInstallationNetworkOptions(installationToken?: string | null): Promise<NetworkOptionsDTO> {
    return this.request<{ options: NetworkOptionsDTO }>("/installation/network/options", {
      headers: this.installationHeaders(installationToken),
    }).then((res) => res.options);
  }

  saveInstallationNetwork(
    input: { localNetworkAccess: boolean; hostname?: string; port?: number },
    installationToken?: string | null,
  ): Promise<InstallationStatusDTO> {
    return this.request<{ status: InstallationStatusDTO }>("/installation/network", {
      method: "PUT",
      headers: this.installationHeaders(installationToken),
      body: JSON.stringify(input),
    }).then((res) => res.status);
  }

  saveInstallationStartup(
    input: Record<string, unknown>,
    installationToken?: string | null,
  ): Promise<InstallationStatusDTO> {
    return this.request<{ status: InstallationStatusDTO }>("/installation/startup", {
      method: "PUT",
      headers: this.installationHeaders(installationToken),
      body: JSON.stringify(input),
    }).then((res) => res.status);
  }

  saveInstallationBackup(
    input: Record<string, unknown>,
    installationToken?: string | null,
  ): Promise<InstallationStatusDTO> {
    return this.request<{ status: InstallationStatusDTO }>("/installation/backup", {
      method: "PUT",
      headers: this.installationHeaders(installationToken),
      body: JSON.stringify(input),
    }).then((res) => res.status);
  }

  getInstallationReview(installationToken?: string | null): Promise<InstallationReviewDTO> {
    return this.request<{ review: InstallationReviewDTO }>("/installation/review", {
      headers: this.installationHeaders(installationToken),
    }).then((res) => res.review);
  }

  applyInstallation(installationToken?: string | null): Promise<InstallationProgressDTO> {
    return this.request<{ progress: InstallationProgressDTO }>("/installation/apply", {
      method: "POST",
      headers: this.installationHeaders(installationToken),
    }).then((res) => res.progress);
  }

  getInstallationCompleteSummary(): Promise<InstallationCompleteDTO> {
    return this.request<{ summary: InstallationCompleteDTO }>("/installation/complete").then(
      (res) => res.summary,
    );
  }

  testInstallationStorage(
    input: { mode: string; customPath?: string },
    installationToken?: string | null,
  ): Promise<{ ok: boolean; message: string }> {
    return this.request<{ result: { ok: boolean; message: string } }>(
      "/installation/storage/test",
      {
        method: "POST",
        headers: this.installationHeaders(installationToken),
        body: JSON.stringify(input),
      },
    ).then((res) => res.result);
  }

  testInstallationNetwork(
    input: { localNetworkAccess: boolean; hostname?: string; port?: number },
    installationToken?: string | null,
  ): Promise<{ ok: boolean; message: string; accessUrl?: string; qrCodeDataUrl?: string }> {
    return this.request<{
      result: {
        ok: boolean;
        message: string;
        accessUrl?: string;
        qrCodeDataUrl?: string;
      };
    }>("/installation/network/test", {
      method: "POST",
      headers: this.installationHeaders(installationToken),
      body: JSON.stringify(input),
    }).then((res) => res.result);
  }

  getUpdateHistory(): Promise<{ history: UpdateHistoryEntryDTO[] }> {
    return this.request("/updates/history");
  }

  // —— Feedback: problem reports and ideas ——

  createFeedback(
    input: import("@orrbit/shared").CreateFeedbackInput,
  ): Promise<{ feedback: import("@orrbit/shared").FeedbackDTO }> {
    return this.request("/feedback", { method: "POST", body: JSON.stringify(input) });
  }

  listFeedbackIdeas(
    query: import("@orrbit/shared").ListIdeasQuery,
  ): Promise<{ items: import("@orrbit/shared").FeedbackDTO[] }> {
    const qs = new URLSearchParams({ filter: query.filter, sort: query.sort });
    return this.request(`/feedback/ideas?${qs}`);
  }

  listMyFeedback(): Promise<{ items: import("@orrbit/shared").FeedbackDTO[] }> {
    return this.request("/feedback/mine");
  }

  getDesktopHealthAccess(): Promise<{ canView: boolean; canManage: boolean }> {
    return this.request("/desktop-health/access");
  }

  getDesktopHealthSummary(days = 14): Promise<import("@orrbit/shared").DesktopHealthSummaryDTO> {
    return this.request(`/desktop-health/summary?days=${days}`);
  }

  setDesktopRolloutHalted(
    channel: import("@orrbit/shared").DesktopHealthChannel,
    version: string,
    halted: boolean,
  ): Promise<void> {
    return this.request(`/desktop-health/rollout/${halted ? "halt" : "resume"}`, {
      method: "POST",
      body: JSON.stringify({ channel, version }),
    });
  }

  getFeedbackAccess(): Promise<{ canTriage: boolean }> {
    return this.request("/feedback/access");
  }

  listFeedbackInbox(
    query: import("@orrbit/shared").FeedbackInboxQuery,
  ): Promise<{ items: import("@orrbit/shared").FeedbackDTO[] }> {
    const qs = new URLSearchParams();
    if (query.kind) qs.set("kind", query.kind);
    if (query.status) qs.set("status", query.status);
    return this.request(`/feedback/inbox${qs.size ? `?${qs}` : ""}`);
  }

  setFeedbackVote(
    feedbackId: string,
    voted: boolean,
  ): Promise<{ feedback: import("@orrbit/shared").FeedbackDTO }> {
    return this.request(`/feedback/${encodeURIComponent(feedbackId)}/vote`, {
      method: voted ? "PUT" : "DELETE",
    });
  }

  updateFeedback(
    feedbackId: string,
    input: import("@orrbit/shared").UpdateFeedbackInput,
  ): Promise<{ feedback: import("@orrbit/shared").FeedbackDTO }> {
    return this.request(`/feedback/${encodeURIComponent(feedbackId)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  deleteFeedback(feedbackId: string): Promise<void> {
    return this.request(`/feedback/${encodeURIComponent(feedbackId)}`, { method: "DELETE" });
  }

  listLinkedAccountProviders(): Promise<{
    providers: import("@orrbit/shared").LinkedAccountProviderDTO[];
  }> {
    return this.request("/connections/providers");
  }

  listMyLinkedAccounts(): Promise<{ accounts: import("@orrbit/shared").LinkedAccountDTO[] }> {
    return this.request("/users/me/connections");
  }

  startAccountLink(
    provider: import("@orrbit/shared").LinkedAccountProvider,
  ): Promise<{ url: string }> {
    return this.request(`/connections/${encodeURIComponent(provider)}/start`, { method: "POST" });
  }

  setLinkedAccountVisible(
    accountId: string,
    visible: boolean,
  ): Promise<{ account: import("@orrbit/shared").LinkedAccountDTO }> {
    return this.request(`/users/me/connections/${encodeURIComponent(accountId)}`, {
      method: "PATCH",
      body: JSON.stringify({ visible }),
    });
  }

  unlinkAccount(accountId: string): Promise<void> {
    return this.request(`/users/me/connections/${encodeURIComponent(accountId)}`, {
      method: "DELETE",
    });
  }

  setListening(
    input: import("@orrbit/shared").ListeningActivityInput,
  ): Promise<{ listening: import("@orrbit/shared").ListeningDTO }> {
    return this.request("/users/me/listening", { method: "PUT", body: JSON.stringify(input) });
  }

  clearListening(): Promise<void> {
    return this.request("/users/me/listening", { method: "DELETE" });
  }

  getListeningArtwork(id: string): Promise<{ artwork: string }> {
    return this.request(`/users/listening/artwork/${encodeURIComponent(id)}`);
  }

  lookupListening(
    userIds: string[],
  ): Promise<{ listening: Record<string, import("@orrbit/shared").ListeningDTO> }> {
    return this.request("/users/listening/lookup", {
      method: "POST",
      body: JSON.stringify({ userIds }),
    });
  }

  getInstancePermissions(): Promise<{
    permissions: import("@orrbit/shared").InstancePermissionsDTO;
  }> {
    return this.request("/instance/me/permissions");
  }

  listInstanceMembers(
    query?: string,
  ): Promise<{ members: import("@orrbit/shared").InstanceMemberDTO[] }> {
    const qs = query ? `?q=${encodeURIComponent(query)}` : "";
    return this.request(`/instance/members${qs}`);
  }

  getRegistrationPolicy(): Promise<import("@orrbit/shared").RegistrationPolicyDTO> {
    return this.request<{ policy: import("@orrbit/shared").RegistrationPolicyDTO }>(
      "/instance/registration-policy",
    ).then((data) => data.policy);
  }

  setRegistrationPolicy(
    policy: import("@orrbit/shared").RegistrationPolicyDTO,
  ): Promise<import("@orrbit/shared").RegistrationPolicyDTO> {
    return this.request<{ policy: import("@orrbit/shared").RegistrationPolicyDTO }>(
      "/instance/registration-policy",
      { method: "PATCH", body: JSON.stringify({ policy }) },
    ).then((data) => data.policy);
  }

  approveInstanceMember(memberId: string): Promise<void> {
    return this.request(`/instance/members/${memberId}/approve`, { method: "PATCH" });
  }

  listInstanceRoles(): Promise<{ roles: import("@orrbit/shared").InstanceRoleDTO[] }> {
    return this.request("/instance/roles");
  }

  createInstanceRole(input: {
    name: string;
    description?: string;
    color?: string;
    permissions?: Record<string, boolean>;
  }): Promise<{ role: import("@orrbit/shared").InstanceRoleDTO }> {
    return this.request("/instance/roles", { method: "POST", body: JSON.stringify(input) });
  }

  updateInstanceRole(
    roleId: string,
    input: Partial<{
      name: string;
      description?: string;
      color?: string;
      permissions?: Record<string, boolean>;
    }>,
  ): Promise<{ role: import("@orrbit/shared").InstanceRoleDTO }> {
    return this.request(`/instance/roles/${roleId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  deleteInstanceRole(roleId: string): Promise<{ ok: true }> {
    return this.request(`/instance/roles/${roleId}`, { method: "DELETE" });
  }

  assignInstanceMemberRoles(
    memberId: string,
    roleIds: string[],
  ): Promise<{ member: import("@orrbit/shared").InstanceMemberDTO }> {
    return this.request(`/instance/members/${memberId}/roles`, {
      method: "PATCH",
      body: JSON.stringify({ roleIds }),
    });
  }

  disableInstanceMember(memberId: string): Promise<{ ok: true }> {
    return this.request(`/instance/members/${memberId}/disable`, { method: "PATCH" });
  }

  restoreInstanceMember(memberId: string): Promise<{ ok: true }> {
    return this.request(`/instance/members/${memberId}/restore`, { method: "PATCH" });
  }

  deleteInstanceMember(
    memberId: string,
    input: { password: string; confirmation: string },
  ): Promise<{ ok: true; status: "deletion_pending" }> {
    return this.request(`/instance/members/${memberId}`, {
      method: "DELETE",
      body: JSON.stringify(input),
    });
  }

  transferInstanceOwnership(input: {
    targetUserId: string;
    password: string;
    confirmation: string;
  }): Promise<{ ok: true }> {
    return this.request("/instance/ownership/transfer", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  // ------------------------ Private messaging (DM) -----------------------
  listDmConversations(
    query: Partial<import("@orrbit/shared").ListDmConversationsQuery> = {},
  ): Promise<import("@orrbit/shared").DmConversationPageDTO> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    const qs = params.toString();
    return this.request(`/dm/conversations${qs ? `?${qs}` : ""}`);
  }

  resolveOrCreateDirectDm(
    userId: string,
  ): Promise<import("@orrbit/shared").DmConversationDetailDTO> {
    return this.request("/dm/conversations/direct", {
      method: "POST",
      body: JSON.stringify({ userId }),
    });
  }

  createDmGroup(
    input: import("@orrbit/shared").CreateGroupConversationInput,
  ): Promise<import("@orrbit/shared").DmConversationDetailDTO> {
    return this.request("/dm/conversations/group", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  getDmConversation(
    conversationId: string,
  ): Promise<import("@orrbit/shared").DmConversationDetailDTO> {
    return this.request(`/dm/conversations/${conversationId}`);
  }

  listDmMessages(
    conversationId: string,
    query: Partial<import("@orrbit/shared").ListDmMessagesQuery> = {},
  ): Promise<import("@orrbit/shared").DmMessagePageDTO> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    const qs = params.toString();
    return this.request(`/dm/conversations/${conversationId}/messages${qs ? `?${qs}` : ""}`);
  }

  createDmMessage(
    conversationId: string,
    input: import("@orrbit/shared").CreateDmMessageInput,
  ): Promise<import("@orrbit/shared").DmMessageDTO> {
    return this.request(`/dm/conversations/${conversationId}/messages`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  createMediaUploadSession(
    input: import("@orrbit/shared").CreateMediaUploadSessionInput,
  ): Promise<import("@orrbit/shared").MediaUploadSessionDTO> {
    return this.request("/media/uploads", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  uploadMediaFile(
    sessionId: string,
    file: File,
    onProgress?: (ratio: number) => void,
    signal?: AbortSignal,
    uploadSession?: import("@orrbit/shared").MediaUploadSessionDTO,
  ): Promise<import("@orrbit/shared").MediaUploadSessionDTO> {
    return scheduleTransfer(
      "message",
      async (scheduledSignal) => {
        const sendPart = (
          method: "POST" | "PUT",
          path: string,
          part: Blob,
          completedBytes: number,
        ) =>
          new Promise<import("@orrbit/shared").MediaUploadSessionDTO>((resolve, reject) => {
            const formData = new FormData();
            formData.append("file", part, file.name);
            const xhr = new XMLHttpRequest();
            xhr.open(method, `${config.apiBase}${path}`);
            const token = this.accessToken;
            if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
            if (this.sessionId) xhr.setRequestHeader("x-session-id", this.sessionId);
            xhr.upload.onprogress = (event) => {
              if (event.lengthComputable && onProgress) {
                onProgress(Math.min(1, (completedBytes + event.loaded) / file.size));
              }
            };
            xhr.onload = () => {
              if (xhr.status >= 200 && xhr.status < 300) {
                try {
                  resolve(
                    JSON.parse(xhr.responseText) as import("@orrbit/shared").MediaUploadSessionDTO,
                  );
                } catch (err) {
                  reject(err);
                }
                return;
              }
              // Surface the server's message, not the raw JSON body, in the attachment tile.
              let code = "UPLOAD_FAILED";
              let message = "Upload failed";
              try {
                const body = JSON.parse(xhr.responseText) as ApiErrorDTO;
                code = body.error?.code ?? code;
                message = body.error?.message ?? message;
              } catch {
                if (xhr.responseText) message = xhr.responseText.slice(0, 200);
              }
              reject(new ApiError(xhr.status, code, message));
            };
            xhr.onerror = () => reject(new ApiError(0, "NETWORK_ERROR", "Upload network error"));
            xhr.onabort = () => reject(new ApiError(0, "ABORTED", "Upload cancelled"));
            const abort = () => xhr.abort();
            scheduledSignal.addEventListener("abort", abort, { once: true });
            xhr.onloadend = () => scheduledSignal.removeEventListener("abort", abort);
            xhr.send(formData);
          });

        if (!uploadSession?.chunkSizeBytes || !uploadSession.totalChunks) {
          return sendPart("POST", `/media/uploads/${sessionId}`, file, 0);
        }

        const received = new Set(uploadSession.receivedChunkIndexes);
        for (let index = 0; index < uploadSession.totalChunks; index += 1) {
          const start = index * uploadSession.chunkSizeBytes;
          const end = Math.min(file.size, start + uploadSession.chunkSizeBytes);
          if (received.has(index)) {
            onProgress?.(end / file.size);
            continue;
          }
          await sendPart(
            "PUT",
            `/media/uploads/${sessionId}/chunks/${index}`,
            file.slice(start, end),
            start,
          );
        }
        return this.request(`/media/uploads/${sessionId}/complete`, {
          method: "POST",
          body: "{}",
          signal: scheduledSignal,
        });
      },
      signal,
    );
  }

  async getFeatureFlags(workspaceId?: string): Promise<FeatureFlagSnapshotDTO> {
    const query = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    const data = await this.request<{ snapshot: FeatureFlagSnapshotDTO }>(`/features${query}`);
    return data.snapshot;
  }

  getMediaAttachment(attachmentId: string): Promise<import("@orrbit/shared").MediaAttachmentDTO> {
    return this.request(`/media/attachments/${attachmentId}`);
  }

  async fetchMediaBlob(
    attachmentId: string,
    variant = "preview",
    priority: TransferPriority = "visible",
    signal?: AbortSignal,
  ): Promise<Blob> {
    return scheduleTransfer(
      priority,
      async (scheduledSignal) => {
        const headers = new Headers();
        if (this.accessToken) headers.set("Authorization", `Bearer ${this.accessToken}`);
        if (this.sessionId) headers.set("x-session-id", this.sessionId);
        const res = await fetch(
          `${config.apiBase}/media/attachments/${attachmentId}/content?variant=${encodeURIComponent(variant)}`,
          { headers, signal: scheduledSignal },
        );
        if (!res.ok) throw await this.parseError(res);
        return res.blob();
      },
      signal,
    );
  }

  listSyncScopes(): Promise<{ scopes: import("@orrbit/shared").SyncScopeDTO[] }> {
    return this.request("/sync/scopes");
  }

  listSyncEvents(
    scopeKind: import("@orrbit/shared").SyncScopeKind,
    scopeId: string,
    after: string,
  ): Promise<{
    events: import("@orrbit/shared").SyncEventDTO[];
    cursor: string;
    retainedFrom: string;
  }> {
    return this.request(`/sync/${scopeKind}/${scopeId}/events?after=${after}&limit=500`);
  }

  getSyncSnapshot(
    scopeKind: import("@orrbit/shared").SyncScopeKind,
    scopeId: string,
  ): Promise<Record<string, unknown> & { cursor: string }> {
    return this.request(`/sync/${scopeKind}/${scopeId}/snapshot`);
  }

  confirmSyncCursor(input: {
    scopeKind: import("@orrbit/shared").SyncScopeKind;
    scopeId: string;
    deviceId: string;
    sequence: string;
  }): Promise<void> {
    return this.request("/sync/cursors", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  retryMediaAttachment(attachmentId: string): Promise<import("@orrbit/shared").MediaAttachmentDTO> {
    return this.request(`/media/attachments/${attachmentId}/retry`, { method: "POST" });
  }

  getDocumentCapabilities(): Promise<{
    capabilities: import("@orrbit/shared").DocumentCapabilitiesDTO;
  }> {
    return this.request("/media/document-capabilities");
  }

  getDataSaverPreferences(): Promise<{
    preferences: import("@orrbit/shared").DataSaverPreferencesDTO;
  }> {
    return this.request("/media/data-saver");
  }

  updateDataSaverPreferences(
    preferences: import("@orrbit/shared").DataSaverPreferencesDTO,
  ): Promise<{ preferences: import("@orrbit/shared").DataSaverPreferencesDTO }> {
    return this.request("/media/data-saver", {
      method: "PUT",
      body: JSON.stringify(preferences),
    });
  }

  getAttachmentRichMeta(
    attachmentId: string,
  ): Promise<import("@orrbit/shared").AttachmentRichMetaDTO> {
    return this.request(`/media/attachments/${attachmentId}/meta`);
  }

  getAttachmentExcerpt(
    attachmentId: string,
  ): Promise<import("@orrbit/shared").AttachmentTextExcerptDTO> {
    return this.request(`/media/attachments/${attachmentId}/excerpt`);
  }

  searchAttachments(
    query: import("@orrbit/shared").AttachmentSearchQuery,
  ): Promise<import("@orrbit/shared").AttachmentSearchResultDTO> {
    const params = new URLSearchParams();
    params.set("q", query.q);
    if (query.filter) params.set("filter", query.filter);
    if (query.conversationId) params.set("conversationId", query.conversationId);
    if (query.channelId) params.set("channelId", query.channelId);
    if (query.senderId) params.set("senderId", query.senderId);
    if (query.from) params.set("from", query.from);
    if (query.to) params.set("to", query.to);
    if (query.cursor) params.set("cursor", query.cursor);
    if (query.limit) params.set("limit", String(query.limit));
    return this.request(`/media/search?${params.toString()}`);
  }

  searchInsideAttachment(
    attachmentId: string,
    q: string,
    limit = 20,
  ): Promise<import("@orrbit/shared").AttachmentSearchResultDTO> {
    const params = new URLSearchParams({ q, limit: String(limit) });
    return this.request(`/media/attachments/${attachmentId}/search?${params.toString()}`);
  }

  listConversationContent(
    conversationId: string,
    query: import("@orrbit/shared").ConversationContentQuery,
  ): Promise<import("@orrbit/shared").ConversationContentPageDTO> {
    const params = new URLSearchParams();
    params.set("tab", query.tab);
    if (query.cursor) params.set("cursor", query.cursor);
    if (query.limit) params.set("limit", String(query.limit));
    if (query.senderId) params.set("senderId", query.senderId);
    if (query.from) params.set("from", query.from);
    if (query.to) params.set("to", query.to);
    return this.request(`/dm/conversations/${conversationId}/content?${params.toString()}`);
  }

  createBulkDownload(
    body: import("@orrbit/shared").CreateBulkDownloadInput,
  ): Promise<{ job: import("@orrbit/shared").BulkDownloadJobDTO }> {
    return this.request("/media/bulk-downloads", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  getBulkDownload(jobId: string): Promise<{ job: import("@orrbit/shared").BulkDownloadJobDTO }> {
    return this.request(`/media/bulk-downloads/${jobId}`);
  }

  cancelBulkDownload(jobId: string): Promise<{ job: import("@orrbit/shared").BulkDownloadJobDTO }> {
    return this.request(`/media/bulk-downloads/${jobId}/cancel`, { method: "POST" });
  }

  async downloadBulkArchive(jobId: string): Promise<Blob> {
    const headers = new Headers();
    if (this.accessToken) headers.set("Authorization", `Bearer ${this.accessToken}`);
    if (this.sessionId) headers.set("x-session-id", this.sessionId);
    const res = await fetch(`${config.apiBase}/media/bulk-downloads/${jobId}/archive`, {
      headers,
    });
    if (!res.ok) throw await this.parseError(res);
    return res.blob();
  }

  cancelMediaUpload(sessionId: string): Promise<void> {
    return this.request(`/media/uploads/${sessionId}`, { method: "DELETE" });
  }

  getComposerCapabilities(): Promise<{
    capabilities: import("@orrbit/shared").ComposerCapabilitiesDTO;
  }> {
    return this.request("/composer/capabilities");
  }

  listScheduledMessages(
    query?: import("@orrbit/shared").ListScheduledMessagesQuery,
  ): Promise<{ scheduled: import("@orrbit/shared").ScheduledMessageDTO[] }> {
    const params = new URLSearchParams();
    if (query?.channelId) params.set("channelId", query.channelId);
    if (query?.dmConversationId) params.set("dmConversationId", query.dmConversationId);
    if (query?.status) params.set("status", query.status);
    if (query?.limit) params.set("limit", String(query.limit));
    const qs = params.toString();
    return this.request(`/composer/scheduled${qs ? `?${qs}` : ""}`);
  }

  createScheduledMessage(
    input: import("@orrbit/shared").CreateScheduledMessageInput,
  ): Promise<{ scheduled: import("@orrbit/shared").ScheduledMessageDTO }> {
    return this.request("/composer/scheduled", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  updateScheduledMessage(
    id: string,
    input: import("@orrbit/shared").UpdateScheduledMessageInput,
  ): Promise<{ scheduled: import("@orrbit/shared").ScheduledMessageDTO }> {
    return this.request(`/composer/scheduled/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  cancelScheduledMessage(
    id: string,
  ): Promise<{ scheduled: import("@orrbit/shared").ScheduledMessageDTO }> {
    return this.request(`/composer/scheduled/${id}/cancel`, { method: "POST" });
  }

  sendScheduledMessageNow(
    id: string,
  ): Promise<{ scheduled: import("@orrbit/shared").ScheduledMessageDTO }> {
    return this.request(`/composer/scheduled/${id}/send-now`, { method: "POST" });
  }

  getChannelDraft(
    channelId: string,
    draftKey = "main",
  ): Promise<{ draft: import("@orrbit/shared").ChannelDraftDTO | null }> {
    return this.request(`/channels/${channelId}/drafts?draftKey=${encodeURIComponent(draftKey)}`);
  }

  putChannelDraft(
    channelId: string,
    input: import("@orrbit/shared").ChannelDraftInput,
  ): Promise<{ draft: import("@orrbit/shared").ChannelDraftDTO }> {
    return this.request(`/channels/${channelId}/drafts`, {
      method: "PUT",
      body: JSON.stringify(input),
    });
  }

  openTemporaryMedia(
    policyId: string,
    sessionId?: string,
  ): Promise<import("@orrbit/shared").TemporaryOpenResultDTO> {
    return this.request(`/composer/temporary/${policyId}/open`, {
      method: "POST",
      body: JSON.stringify({ sessionId }),
    });
  }

  updateDmMessage(
    messageId: string,
    content: string,
    expectedVersion: number,
  ): Promise<import("@orrbit/shared").DmMessageDTO> {
    return this.request(`/dm/messages/${messageId}`, {
      method: "PATCH",
      body: JSON.stringify({ content, expectedVersion }),
    });
  }

  deleteDmMessageForEveryone(messageId: string): Promise<void> {
    return this.request(`/dm/messages/${messageId}/everyone`, { method: "DELETE" });
  }

  hideDmMessageForMe(messageId: string): Promise<void> {
    return this.request(`/dm/messages/${messageId}/me`, { method: "DELETE" });
  }

  toggleDmReaction(
    messageId: string,
    emoji: string,
  ): Promise<{ reactions: import("@orrbit/shared").DmReactionDTO[] }> {
    return this.request(`/dm/messages/${messageId}/reactions`, {
      method: "POST",
      body: JSON.stringify({ emoji }),
    });
  }

  markDmRead(conversationId: string, lastReadMessageId: string): Promise<void> {
    return this.request(`/dm/conversations/${conversationId}/read`, {
      method: "POST",
      body: JSON.stringify({ lastReadMessageId }),
    });
  }

  getDmDraft(conversationId: string): Promise<import("@orrbit/shared").DmDraftDTO | null> {
    return this.request(`/dm/conversations/${conversationId}/draft`);
  }

  saveDmDraft(
    conversationId: string,
    input: { content: string; replyToMessageId?: string | null },
  ): Promise<import("@orrbit/shared").DmDraftDTO> {
    return this.request(`/dm/conversations/${conversationId}/draft`, {
      method: "PUT",
      body: JSON.stringify(input),
    });
  }

  listDmRequests(): Promise<{ requests: import("@orrbit/shared").DmRequestDTO[] }> {
    return this.request("/dm/requests");
  }

  acceptDmRequest(requestId: string): Promise<import("@orrbit/shared").DmConversationDetailDTO> {
    return this.request(`/dm/requests/${requestId}/accept`, { method: "POST" });
  }

  declineDmRequest(requestId: string): Promise<void> {
    return this.request(`/dm/requests/${requestId}/decline`, { method: "POST" });
  }

  blockDmRequest(requestId: string): Promise<void> {
    return this.request(`/dm/requests/${requestId}/block`, { method: "POST" });
  }

  listDmContacts(): Promise<{
    contacts: import("@orrbit/shared").ContactDTO[];
    incoming: import("@orrbit/shared").ContactDTO[];
    outgoing: import("@orrbit/shared").ContactDTO[];
  }> {
    return this.request("/dm/contacts");
  }

  searchOrrbitUsers(
    query: { q: string; cursor?: string; limit?: number },
    signal?: AbortSignal,
  ): Promise<import("@orrbit/shared").GlobalUserSearchPageDTO> {
    const params = new URLSearchParams({ q: query.q });
    if (query.cursor) params.set("cursor", query.cursor);
    if (query.limit) params.set("limit", String(query.limit));
    return this.request(`/dm/users/search?${params.toString()}`, { signal });
  }

  sendDmContactRequest(userId: string): Promise<import("@orrbit/shared").ContactDTO> {
    return this.request("/dm/contacts", {
      method: "POST",
      body: JSON.stringify({ userId }),
    });
  }

  acceptDmContact(requestId: string): Promise<import("@orrbit/shared").ContactDTO> {
    return this.request(`/dm/contacts/${requestId}/accept`, { method: "POST" });
  }

  declineDmContact(requestId: string): Promise<void> {
    return this.request(`/dm/contacts/${requestId}/decline`, { method: "POST" });
  }

  cancelDmContact(requestId: string): Promise<void> {
    return this.request(`/dm/contacts/${requestId}`, { method: "DELETE" });
  }

  removeDmContact(userId: string): Promise<void> {
    return this.request(`/dm/contacts/user/${userId}`, { method: "DELETE" });
  }

  listDmBlocks(): Promise<{ blocked: import("@orrbit/shared").DmUserSummaryDTO[] }> {
    return this.request("/dm/blocks");
  }

  blockDmUser(userId: string): Promise<void> {
    return this.request(`/dm/blocks/${userId}`, { method: "POST" });
  }

  getCompactProfile(
    userId: string,
    workspaceId?: string | null,
  ): Promise<import("@orrbit/shared").CompactProfileDTO> {
    const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return this.request<{ profile: import("@orrbit/shared").CompactProfileDTO }>(
      `/users/${userId}/profile${qs}`,
    ).then((r) => r.profile);
  }

  getFullProfile(
    userId: string,
    workspaceId?: string | null,
  ): Promise<import("@orrbit/shared").FullProfileDTO> {
    const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    return this.request<{ profile: import("@orrbit/shared").FullProfileDTO }>(
      `/users/${userId}/profile/full${qs}`,
    ).then((r) => r.profile);
  }

  setUserNickname(
    userId: string,
    nickname: string,
  ): Promise<{ targetId: string; nickname: string }> {
    return this.request(`/dm/users/${userId}/nickname`, {
      method: "PUT",
      body: JSON.stringify({ nickname }),
    });
  }

  clearUserNickname(userId: string): Promise<void> {
    return this.request(`/dm/users/${userId}/nickname`, { method: "DELETE" });
  }

  getUserPrivateNote(userId: string): Promise<{ note: string | null }> {
    return this.request(`/dm/users/${userId}/note`);
  }

  setUserPrivateNote(userId: string, note: string): Promise<{ targetId: string; note: string }> {
    return this.request(`/dm/users/${userId}/note`, {
      method: "PUT",
      body: JSON.stringify({ note }),
    });
  }

  reportDmUser(userId: string, reason = "other"): Promise<{ id: string }> {
    return this.request("/dm/reports", {
      method: "POST",
      body: JSON.stringify({
        reason,
        destination: "local_instance",
        targetUserId: userId,
      }),
    });
  }

  unblockDmUser(userId: string): Promise<void> {
    return this.request(`/dm/blocks/${userId}`, { method: "DELETE" });
  }

  updateDmGroup(
    conversationId: string,
    input: import("@orrbit/shared").UpdateGroupConversationInput,
  ): Promise<import("@orrbit/shared").DmConversationDetailDTO> {
    return this.request(`/dm/conversations/${conversationId}/group`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  addDmGroupMember(
    conversationId: string,
    userId: string,
  ): Promise<import("@orrbit/shared").DmConversationDetailDTO> {
    return this.request(`/dm/conversations/${conversationId}/members`, {
      method: "POST",
      body: JSON.stringify({ userId }),
    });
  }

  removeDmGroupMember(
    conversationId: string,
    userId: string,
  ): Promise<import("@orrbit/shared").DmConversationDetailDTO> {
    return this.request(`/dm/conversations/${conversationId}/members/${userId}`, {
      method: "DELETE",
    });
  }

  leaveDmGroup(conversationId: string): Promise<void> {
    return this.request(`/dm/conversations/${conversationId}/leave`, { method: "POST" });
  }

  transferDmGroupOwnership(
    conversationId: string,
    userId: string,
  ): Promise<import("@orrbit/shared").DmConversationDetailDTO> {
    return this.request(`/dm/conversations/${conversationId}/transfer`, {
      method: "POST",
      body: JSON.stringify({ userId }),
    });
  }

  async uploadDmGroupIcon(
    conversationId: string,
    file: File,
  ): Promise<import("@orrbit/shared").DmConversationDetailDTO> {
    const formData = new FormData();
    formData.append("icon", file);
    return this.uploadRequest<import("@orrbit/shared").DmConversationDetailDTO>(
      `/dm/conversations/${conversationId}/icon`,
      formData,
    );
  }

  removeDmGroupIcon(
    conversationId: string,
  ): Promise<import("@orrbit/shared").DmConversationDetailDTO> {
    return this.request(`/dm/conversations/${conversationId}/icon`, { method: "DELETE" });
  }

  getDmCapabilities(): Promise<import("@orrbit/shared").DmCapabilitiesDTO> {
    return this.request("/dm/capabilities");
  }

  listDmRevisions(
    messageId: string,
  ): Promise<{ revisions: import("@orrbit/shared").DmMessageRevisionDTO[] }> {
    return this.request(`/dm/messages/${messageId}/revisions`);
  }

  forwardDmMessages(
    input: import("@orrbit/shared").ForwardDmMessagesInput,
  ): Promise<{ messages: import("@orrbit/shared").DmMessageDTO[] }> {
    return this.request("/dm/messages/forward", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  openDmThread(messageId: string): Promise<{ rootId: string; conversationId: string }> {
    return this.request(`/dm/messages/${messageId}/thread`, { method: "POST" });
  }

  listDmThreadReplies(
    rootId: string,
    query: Partial<import("@orrbit/shared").ListDmMessagesQuery> = {},
  ): Promise<import("@orrbit/shared").DmMessagePageDTO> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    const qs = params.toString();
    return this.request(`/dm/messages/${rootId}/thread/replies${qs ? `?${qs}` : ""}`);
  }

  followDmThread(rootId: string, muted?: boolean): Promise<{ followed: boolean; muted: boolean }> {
    return this.request(`/dm/messages/${rootId}/thread/follow`, {
      method: "POST",
      body: JSON.stringify({ muted }),
    });
  }

  unfollowDmThread(rootId: string): Promise<void> {
    return this.request(`/dm/messages/${rootId}/thread/follow`, { method: "DELETE" });
  }

  pinDmMessage(messageId: string): Promise<import("@orrbit/shared").DmPinnedMessageDTO> {
    return this.request(`/dm/messages/${messageId}/pin`, { method: "POST" });
  }

  unpinDmMessage(messageId: string): Promise<void> {
    return this.request(`/dm/messages/${messageId}/pin`, { method: "DELETE" });
  }

  listDmPins(
    conversationId: string,
  ): Promise<{ pins: import("@orrbit/shared").DmPinnedMessageDTO[] }> {
    return this.request(`/dm/conversations/${conversationId}/pins`);
  }

  saveDmMessage(
    messageId: string,
    note?: string,
  ): Promise<import("@orrbit/shared").DmSavedMessageDTO> {
    return this.request(`/dm/messages/${messageId}/save`, {
      method: "POST",
      body: JSON.stringify(note !== undefined ? { note } : {}),
    });
  }

  unsaveDmMessage(messageId: string): Promise<void> {
    return this.request(`/dm/messages/${messageId}/save`, { method: "DELETE" });
  }

  listSavedDmMessages(): Promise<{ saved: import("@orrbit/shared").DmSavedMessageDTO[] }> {
    return this.request("/dm/saved");
  }

  searchDm(
    query: Partial<import("@orrbit/shared").DmSearchQuery> & { q: string },
  ): Promise<{ hits: import("@orrbit/shared").DmSearchHitDTO[]; nextCursor: string | null }> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    return this.request(`/dm/search?${params.toString()}`);
  }

  searchInDmConversation(
    conversationId: string,
    query: Partial<import("@orrbit/shared").DmSearchQuery> & { q: string },
  ): Promise<{ hits: import("@orrbit/shared").DmSearchHitDTO[]; nextCursor: string | null }> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    return this.request(`/dm/conversations/${conversationId}/search?${params.toString()}`);
  }

  muteDmConversation(
    conversationId: string,
    durationMinutes: number,
    muteBadge?: boolean,
  ): Promise<import("@orrbit/shared").DmConversationDetailDTO> {
    return this.request(`/dm/conversations/${conversationId}/mute`, {
      method: "POST",
      body: JSON.stringify({ durationMinutes, muteBadge }),
    });
  }

  archiveDmConversation(
    conversationId: string,
  ): Promise<import("@orrbit/shared").DmConversationListItemDTO> {
    return this.request(`/dm/conversations/${conversationId}/archive`, { method: "POST" });
  }

  unarchiveDmConversation(
    conversationId: string,
  ): Promise<import("@orrbit/shared").DmConversationListItemDTO> {
    return this.request(`/dm/conversations/${conversationId}/unarchive`, { method: "POST" });
  }

  pinDmConversation(
    conversationId: string,
  ): Promise<import("@orrbit/shared").DmConversationListItemDTO> {
    return this.request(`/dm/conversations/${conversationId}/pin`, { method: "POST" });
  }

  unpinDmConversation(
    conversationId: string,
  ): Promise<import("@orrbit/shared").DmConversationListItemDTO> {
    return this.request(`/dm/conversations/${conversationId}/unpin`, { method: "POST" });
  }

  /** Public system status — no infrastructure details. */
  getPublicStatus(days = 30): Promise<PublicStatusDTO> {
    const params = new URLSearchParams({ days: String(days) });
    return this.request(`/status?${params.toString()}`);
  }

  getStatusManagementAccess(): Promise<StatusManagementAccessDTO> {
    return this.request("/status/management/access");
  }

  createStatusIncident(input: {
    title: string;
    body: string;
    affectedCapabilities: StatusCapabilityId[];
  }): Promise<{ incident: StatusIncidentDTO }> {
    return this.request("/status/incidents", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  updateStatusIncident(
    incidentId: string,
    input: { lifecycle: IncidentLifecycle; body: string },
  ): Promise<{ incident: StatusIncidentDTO }> {
    return this.request(`/status/incidents/${incidentId}/updates`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  createStatusMaintenance(input: {
    title: string;
    body?: string | null;
    affectedCapabilities: StatusCapabilityId[];
    plannedStartAt: string;
    plannedEndAt?: string | null;
  }): Promise<{ maintenance: StatusMaintenanceDTO }> {
    return this.request("/status/maintenance", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  updateStatusMaintenance(
    maintenanceId: string,
    input: { lifecycle: MaintenanceLifecycle },
  ): Promise<{ maintenance: StatusMaintenanceDTO }> {
    return this.request(`/status/maintenance/${maintenanceId}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  getOperationsAccess(): Promise<{ allowed: boolean }> {
    return this.request("/operations/access");
  }

  getOperationsOverview(): Promise<OperationsOverview> {
    return this.request("/operations/overview");
  }

  listOperationsReliabilityResults(limit = 20): Promise<{ runs: OperationsReliabilityRun[] }> {
    return this.request(`/operations/reliability/results?limit=${limit}`);
  }

  getOperationsReliabilityResult(runId: string): Promise<{ run: OperationsReliabilityResult }> {
    return this.request(`/operations/reliability/results/${encodeURIComponent(runId)}`);
  }

  listOperationsBackups(): Promise<{ backups: OperationsBackup[] }> {
    return this.request("/operations/backups");
  }

  createOperationsBackup(input: {
    password: string;
    code?: string;
  }): Promise<{ backup: OperationsBackup }> {
    return this.request("/operations/backups", {
      method: "POST",
      body: JSON.stringify({ ...input, kind: "manual", protected: true }),
    });
  }

  verifyOperationsBackup(
    backupId: string,
    input: { password: string; code?: string },
  ): Promise<{ backup: OperationsBackup }> {
    return this.request(`/operations/backups/${backupId}/verify`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  testOperationsRestore(
    backupId: string,
    input: { password: string; code?: string },
  ): Promise<{ backup: OperationsBackup }> {
    return this.request(`/operations/backups/${backupId}/restore-test`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  setOperationsMaintenance(input: {
    enabled: boolean;
    message?: string;
    estimatedEndAt?: string | null;
    password: string;
    code?: string;
  }): Promise<{ maintenance: OperationsOverview["maintenance"] }> {
    return this.request("/operations/maintenance", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }
}

export const api = new ApiClient();

/** Debounced username availability helper (default 300 ms). */
export class DebouncedUsernameChecker {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private requestId = 0;

  constructor(private debounceMs = 300) {}

  check(
    username: string,
    callback: (result: UsernameCheckResult | null, failed?: boolean) => void,
  ): void {
    if (this.timer) clearTimeout(this.timer);
    const trimmed = username.trim();
    if (!trimmed) {
      callback(null);
      return;
    }
    const currentRequest = ++this.requestId;
    this.timer = setTimeout(() => {
      void api
        .usernameCheck(trimmed)
        .then((result) => {
          if (currentRequest !== this.requestId) return;
          callback(result);
        })
        .catch(() => {
          if (currentRequest !== this.requestId) return;
          callback(null, true);
        });
    }, this.debounceMs);
  }

  cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.requestId += 1;
  }
}
