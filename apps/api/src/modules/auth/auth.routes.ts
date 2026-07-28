import type { FastifyInstance } from "fastify";
import {
  emailChangeConfirmSchema,
  emailChangeRequestSchema,
  emailVerifySchema,
  login2faSchema,
  loginSchema,
  logoutSchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  refreshSchema,
  registerSchema,
  regenerateRecoveryCodesSchema,
  resendEmailVerificationSchema,
  twoFactorDisableSchema,
  twoFactorSetupSchema,
  twoFactorVerifySchema,
  usernameCheckQuerySchema,
  changeUsernameSchema,
  completeOnboardingSchema,
  cancelAccountDeletionSchema,
  exportDownloadTokenSchema,
} from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import { enforceRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import * as authService from "./auth.service.js";
import * as emailVerification from "./email-verification.service.js";
import * as twoFactor from "./two-factor.service.js";
import * as usernameService from "./username.service.js";
import * as passwordRecovery from "./password-recovery.service.js";
import * as inviteService from "../workspaces/invite.service.js";
import { compatibilityFromHeaders } from "../compatibility/compatibility.service.js";
import {
  cancelAccountDeletion,
  getAccountDeletionStatus,
} from "../lifecycle/account-lifecycle.service.js";

async function authResponse<T extends object>(
  request: { headers: Record<string, string | string[] | undefined> },
  result: T,
) {
  return {
    ...result,
    compatibility: await compatibilityFromHeaders(request.headers),
  };
}

function sessionMetadata(request: {
  headers: Record<string, string | string[] | undefined>;
  ip: string;
}): authService.SessionMetadata {
  const userAgent = request.headers["user-agent"];
  const platform = request.headers["x-client-platform"];
  const normalizedAgent = Array.isArray(userAgent) ? userAgent[0] : userAgent;
  return {
    name: normalizedAgent?.slice(0, 80) || "Unknown device",
    userAgent: normalizedAgent?.slice(0, 512),
    platform: (Array.isArray(platform) ? platform[0] : platform)?.slice(0, 80),
    ipAddress: request.ip,
  };
}

function auditContext(request: { ip: string; headers: Record<string, string | string[] | undefined> }) {
  const userAgent = request.headers["user-agent"];
  return {
    ipAddress: request.ip,
    userAgent: (Array.isArray(userAgent) ? userAgent[0] : userAgent)?.slice(0, 512),
  };
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post("/auth/account-deletion/cancel", async (request, reply) => {
    await enforceRateLimit(rateLimitKey("account-deletion-cancel", request.ip), 5, 300);
    const input = cancelAccountDeletionSchema.parse(request.body);
    await cancelAccountDeletion(input.identifier, input.password);
    return reply.status(204).send();
  });

  app.get("/auth/account-deletion/:jobId", async (request) => {
    await enforceRateLimit(rateLimitKey("account-deletion-status", request.ip), 30, 60);
    const { jobId } = request.params as { jobId: string };
    const { token } = exportDownloadTokenSchema.parse(request.query);
    return { job: await getAccountDeletionStatus(jobId, token) };
  });

  app.get("/auth/invitations/:token", async (request, reply) => {
    await enforceRateLimit(rateLimitKey("invite-preview", request.ip), 30, 60);
    const { token } = request.params as { token: string };
    const preview = await inviteService.getInvitePreview(token);
    return reply.send({ preview });
  });

  app.get("/auth/username/check", async (request, reply) => {
    const { username } = usernameCheckQuerySchema.parse(request.query);
    await enforceRateLimit(
      rateLimitKey("username-check", request.ip),
      30,
      60,
    );
    const result = await usernameService.checkUsernameAvailability(username);
    return reply.send(result);
  });

  app.post("/auth/register", async (request, reply) => {
    const input = registerSchema.parse(request.body);
    const result = await authService.register(input, sessionMetadata(request));
    return reply.status(201).send(await authResponse(request, result));
  });

  app.post("/auth/login", async (request, reply) => {
    const input = loginSchema.parse(request.body);
    const result = await authService.login(input, sessionMetadata(request));
    return reply.send(await authResponse(request, result));
  });

  app.post("/auth/login/2fa", async (request, reply) => {
    const input = login2faSchema.parse(request.body);
    const result = await authService.completeLogin2fa(
      input,
      sessionMetadata(request),
    );
    return reply.send(await authResponse(request, result));
  });

  app.post("/auth/refresh", async (request, reply) => {
    const { refreshToken } = refreshSchema.parse(request.body);
    const tokens = await authService.refresh(refreshToken);
    return reply.send(await authResponse(request, { tokens }));
  });

  app.post("/auth/logout", async (request, reply) => {
    const { refreshToken } = logoutSchema.parse(request.body);
    await authService.logout(refreshToken);
    return reply.status(204).send();
  });

  app.get("/auth/me", { preHandler: authenticate }, async (request, reply) => {
    const { id } = requireUser(request);
    const user = await authService.getCurrentUser(id);
    return reply.send({ user });
  });

  app.post("/auth/onboarding/complete", { preHandler: authenticate }, async (request, reply) => {
    const { version } = completeOnboardingSchema.parse(request.body);
    const user = await authService.completeOnboarding(requireUser(request).id, version);
    return reply.send({ user });
  });

  app.post("/auth/email/verify", async (request, reply) => {
    const { token } = emailVerifySchema.parse(request.body);
    const user = await emailVerification.verifyEmail(token, auditContext(request));
    return reply.send({ user });
  });

  app.post("/auth/email/resend-verification", async (request, reply) => {
    const { email } = resendEmailVerificationSchema.parse(request.body);
    await enforceRateLimit(rateLimitKey("email-resend", request.ip), 5, 3600);
    await emailVerification.resendVerificationEmail(email, auditContext(request));
    return reply.status(204).send();
  });

  app.post("/auth/password-reset/request", async (request, reply) => {
    const { email } = passwordResetRequestSchema.parse(request.body);
    await enforceRateLimit(rateLimitKey("password-reset", request.ip), 5, 3600);
    const result = await passwordRecovery.requestPasswordReset(email, auditContext(request));
    return reply.send(result);
  });

  app.post("/auth/password-reset/confirm", async (request, reply) => {
    const input = passwordResetConfirmSchema.parse(request.body);
    await enforceRateLimit(rateLimitKey("password-reset-confirm", request.ip), 10, 3600);
    await passwordRecovery.confirmPasswordReset(
      input.token,
      input.password,
      auditContext(request),
    );
    return reply.status(204).send();
  });

  app.post("/auth/2fa/setup", { preHandler: authenticate }, async (request, reply) => {
    const { password } = twoFactorSetupSchema.parse(request.body);
    const setup = await twoFactor.setupTwoFactor(
      requireUser(request).id,
      password,
      auditContext(request),
    );
    return reply.send(setup);
  });

  app.post("/auth/2fa/verify", { preHandler: authenticate }, async (request, reply) => {
    const { code } = twoFactorVerifySchema.parse(request.body);
    const result = await twoFactor.verifyAndEnableTwoFactor(
      requireUser(request).id,
      code,
      auditContext(request),
    );
    return reply.send(result);
  });

  app.post("/auth/2fa/disable", { preHandler: authenticate }, async (request, reply) => {
    const input = twoFactorDisableSchema.parse(request.body);
    const user = await twoFactor.disableTwoFactor(
      requireUser(request).id,
      input.password,
      input.code,
      auditContext(request),
    );
    return reply.send({ user });
  });

  app.post(
    "/auth/2fa/recovery-codes/regenerate",
    { preHandler: authenticate },
    async (request, reply) => {
      const { password } = regenerateRecoveryCodesSchema.parse(request.body);
      const recoveryCodes = await twoFactor.regenerateRecoveryCodes(
        requireUser(request).id,
        password,
        auditContext(request),
      );
      return reply.send({ recoveryCodes });
    },
  );

  app.patch(
    "/settings/profile/username",
    { preHandler: authenticate },
    async (request, reply) => {
      const input = changeUsernameSchema.parse(request.body);
      const user = await usernameService.changeUsername(
        requireUser(request).id,
        input,
        auditContext(request),
      );
      return reply.send({ user });
    },
  );

  app.post(
    "/settings/email/change-request",
    { preHandler: authenticate },
    async (request, reply) => {
      const input = emailChangeRequestSchema.parse(request.body);
      await emailVerification.requestEmailChange(
        requireUser(request).id,
        input.newEmail,
        input.password,
        auditContext(request),
      );
      return reply.status(204).send();
    },
  );

  app.post("/settings/email/confirm", async (request, reply) => {
    const { token } = emailChangeConfirmSchema.parse(request.body);
    const user = await emailVerification.confirmEmailChange(
      token,
      auditContext(request),
    );
    return reply.send({ user });
  });
}
