import {
  linkedAccountIdParamSchema,
  linkedAccountProviderParamSchema,
  updateLinkedAccountSchema,
} from "@orrbit/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { enforceDualRateLimit, enforceRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as connectionsService from "./connections.service.js";

export async function connectionRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/connections/providers", async () => ({
    providers: connectionsService.listProviders(),
  }));

  app.get("/users/me/connections", async (request) => ({
    accounts: await connectionsService.listMine(requireUser(request).id),
  }));

  app.post("/connections/:provider/start", async (request) => {
    const user = requireUser(request);
    await enforceRateLimit(rateLimitKey("link-start", user.id), 10, 60, "LINK_RATE_LIMITED");
    const { provider } = linkedAccountProviderParamSchema.parse(request.params);
    return { url: await connectionsService.startLink(user.id, provider) };
  });

  app.patch("/users/me/connections/:accountId", async (request) => {
    const user = requireUser(request);
    const { accountId } = linkedAccountIdParamSchema.parse(request.params);
    const { visible } = updateLinkedAccountSchema.parse(request.body);
    return { account: await connectionsService.setVisible(user.id, accountId, visible) };
  });

  app.delete("/users/me/connections/:accountId", async (request, reply) => {
    const user = requireUser(request);
    const { accountId } = linkedAccountIdParamSchema.parse(request.params);
    await connectionsService.unlink(user.id, accountId);
    reply.code(204);
  });
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!,
  );
}

const PROVIDER_NAMES = { discord: "Discord", github: "GitHub", steam: "Steam" } as const;

const TEXT = {
  en: {
    linked: (service: string, name: string) => [
      `${service} linked`,
      `<strong>${name}</strong> is now linked to your Orrbit account. You can close this window and go back to Orrbit.`,
    ],
    cancelled: ["Linking cancelled", "Nothing was linked. You can close this window."],
    expired: [
      "Link expired",
      "This link was already used or is more than 10 minutes old. Start again from Orrbit.",
    ],
    taken: [
      "Account already in use",
      "This account is already linked to another Orrbit account. Unlink it there first.",
    ],
    unavailable: ["Not available", "This service is not set up on this Orrbit server."],
    failed: [
      "Something went wrong",
      "The other service could not confirm your account. Try again later.",
    ],
    note: "Orrbit only keeps your public name and identifier. No password or access is kept.",
  },
  fr: {
    linked: (service: string, name: string) => [
      `${service} lié`,
      `<strong>${name}</strong> est maintenant lié à votre compte Orrbit. Vous pouvez fermer cette fenêtre et revenir sur Orrbit.`,
    ],
    cancelled: ["Liaison annulée", "Rien n’a été lié. Vous pouvez fermer cette fenêtre."],
    expired: [
      "Lien expiré",
      "Ce lien a déjà servi ou date de plus de 10 minutes. Recommencez depuis Orrbit.",
    ],
    taken: [
      "Compte déjà utilisé",
      "Ce compte est déjà lié à un autre compte Orrbit. Déliez-le d’abord là-bas.",
    ],
    unavailable: ["Indisponible", "Ce service n’est pas configuré sur ce serveur Orrbit."],
    failed: [
      "Un problème est survenu",
      "L’autre service n’a pas pu confirmer votre compte. Réessayez plus tard.",
    ],
    note: "Orrbit garde seulement votre nom public et votre identifiant. Aucun mot de passe ni accès n’est conservé.",
  },
};

function language(request: FastifyRequest): "en" | "fr" {
  const header = String(request.headers["accept-language"] ?? "");
  return /^fr\b/i.test(header.trim()) ? "fr" : "en";
}

function page(lang: "en" | "fr", ok: boolean, title: string, body: string): string {
  const mark = ok ? "✓" : "!";
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Orrbit</title><style>body{margin:0;background:#17191f;color:#f6f7fb;font:16px system-ui,sans-serif;display:grid;min-height:100vh;place-items:center}.card{width:min(440px,calc(100% - 48px));padding:32px;border:1px solid #363a46;border-radius:16px;background:#20232b;text-align:center}.mark{width:48px;height:48px;margin:0 auto 16px;border-radius:50%;display:grid;place-items:center;font-size:24px;font-weight:700;background:${ok ? "#1f9d55" : "#c2410c"}}h1{font-size:22px;margin:0 0 10px}p{color:#b6bbc8;line-height:1.5;margin:0}strong{color:#f6f7fb}.fine{margin-top:20px;font-size:13px;color:#8b90a0}</style></head><body><main class="card"><div class="mark">${mark}</div><h1>${escapeHtml(title)}</h1><p>${body}</p><p class="fine">${escapeHtml(TEXT[lang].note)}</p></main></body></html>`;
}

/** Where Discord, GitHub and Steam send the browser back. Not authenticated: the state proves who asked. */
export async function connectionCallbackRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/connections/:provider/callback", async (request, reply) => {
    await enforceDualRateLimit(
      rateLimitKey("link-callback", request.ip),
      { limit: 20, windowSeconds: 60 },
      { limit: 200, windowSeconds: 3_600 },
      "LINK_RATE_LIMITED",
    );
    reply
      .header(
        "Content-Security-Policy",
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      )
      .header("Cache-Control", "no-store")
      .header("Referrer-Policy", "no-referrer")
      .header("X-Content-Type-Options", "nosniff")
      .type("text/html; charset=utf-8");

    const lang = language(request);
    const text = TEXT[lang];
    const parsed = linkedAccountProviderParamSchema.safeParse(request.params);
    if (!parsed.success) {
      reply.code(404);
      return reply.send(page(lang, false, text.unavailable[0]!, escapeHtml(text.unavailable[1]!)));
    }
    const provider = parsed.data.provider;
    const query: Record<string, string | undefined> = {};
    for (const [name, value] of Object.entries((request.query ?? {}) as Record<string, unknown>)) {
      if (typeof value === "string" && value.length <= 2_048) query[name] = value;
    }

    const outcome = await connectionsService.completeLink(provider, query).catch((error) => {
      request.log.error({ err: error, provider }, "linking an account failed");
      return { ok: false as const, reason: "upstream" as const };
    });
    if (outcome.ok) {
      const [title, body] = text.linked(
        PROVIDER_NAMES[provider],
        escapeHtml(outcome.account.displayName ?? outcome.account.username),
      );
      return reply.send(page(lang, true, title!, body!));
    }
    const [title, body] =
      outcome.reason === "cancelled"
        ? text.cancelled
        : outcome.reason === "expired" || outcome.reason === "invalid"
          ? text.expired
          : outcome.reason === "taken"
            ? text.taken
            : outcome.reason === "unavailable"
              ? text.unavailable
              : text.failed;
    reply.code(outcome.reason === "upstream" ? 502 : 400);
    return reply.send(page(lang, false, title!, escapeHtml(body!)));
  });
}
