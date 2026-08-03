import { inviteCodeParamSchema } from "@orrbit/shared";
import type { FastifyInstance } from "fastify";
import { publicBaseUrl } from "../../config/env.js";
import { enforceDualRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { getInvitePreview } from "./invite.service.js";

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!,
  );
}

function page(body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Orrbit invitation</title><style>body{margin:0;background:#17191f;color:#f6f7fb;font:16px system-ui,sans-serif;display:grid;min-height:100vh;place-items:center}.card{width:min(420px,calc(100% - 48px));padding:32px;border:1px solid #363a46;border-radius:16px;background:#20232b;text-align:center}h1{font-size:24px;margin:0 0 10px}p{color:#b6bbc8;line-height:1.5}.button{display:block;margin-top:24px;padding:12px 18px;border-radius:8px;background:#ff6b18;color:#fff;text-decoration:none;font-weight:700}.fine{font-size:13px}</style></head><body><main class="card">${body}</main></body></html>`;
}

export async function invitePageRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/invites/:code", async (request) => {
    await enforceDualRateLimit(
      rateLimitKey("invite-preview", request.ip),
      { limit: 15, windowSeconds: 60 },
      { limit: 100, windowSeconds: 3_600 },
      "INVITE_LOOKUP_RATE_LIMITED",
    );
    const { code } = inviteCodeParamSchema.parse(request.params);
    return { invite: await getInvitePreview(code) };
  });

  app.get("/invite/:code", async (request, reply) => {
    await enforceDualRateLimit(
      rateLimitKey("invite-page", request.ip),
      { limit: 15, windowSeconds: 60 },
      { limit: 100, windowSeconds: 3_600 },
      "INVITE_LOOKUP_RATE_LIMITED",
    );
    const { code } = inviteCodeParamSchema.parse(request.params);
    reply
      .header(
        "Content-Security-Policy",
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      )
      .header("Cache-Control", "no-store")
      .header("Referrer-Policy", "no-referrer")
      .header("X-Content-Type-Options", "nosniff")
      .type("text/html; charset=utf-8");

    try {
      const invite = await getInvitePreview(code);
      const valid = !invite.expired && !invite.revoked && !invite.maxUsesReached;
      if (!valid) {
        return reply.send(
          page(
            "<h1>Invitation unavailable</h1><p>This invitation has expired or can no longer be used.</p>",
          ),
        );
      }
      const deepLink = `orrbit://invite/${code}?instance=${encodeURIComponent(publicBaseUrl)}`;
      return reply.send(
        page(
          `<h1>Join ${escapeHtml(invite.workspaceName)}</h1><p>${invite.memberCount} member${invite.memberCount === 1 ? "" : "s"} on this workspace.</p><a class="button" href="${escapeHtml(deepLink)}">Open Orrbit</a><p class="fine">Orrbit must be installed on this device.</p>`,
        ),
      );
    } catch {
      return reply
        .status(404)
        .send(
          page(
            "<h1>Invitation unavailable</h1><p>This invitation is invalid or no longer exists.</p>",
          ),
        );
    }
  });
}
