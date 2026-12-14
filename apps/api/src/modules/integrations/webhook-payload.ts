import { z } from "zod";

export const outgoingWebhookProviders = ["discord", "slack", "generic"] as const;
export const outgoingWebhookEvents = ["update.published", "member.joined"] as const;

export type OutgoingWebhookProviderName = (typeof outgoingWebhookProviders)[number];
export type OutgoingWebhookEventName = (typeof outgoingWebhookEvents)[number];

export const createOutgoingWebhookSchema = z.object({
  provider: z.enum(outgoingWebhookProviders),
  name: z.string().trim().min(1).max(80),
  url: z.string().trim().url().max(500),
  events: z.array(z.enum(outgoingWebhookEvents)).min(1).max(outgoingWebhookEvents.length),
  enabled: z.boolean().optional(),
});

export const updateOutgoingWebhookSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    url: z.string().trim().url().max(500).optional(),
    events: z
      .array(z.enum(outgoingWebhookEvents))
      .min(1)
      .max(outgoingWebhookEvents.length)
      .optional(),
    enabled: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "No changes" });

export type CreateOutgoingWebhookInput = z.infer<typeof createOutgoingWebhookSchema>;
export type UpdateOutgoingWebhookInput = z.infer<typeof updateOutgoingWebhookSchema>;

const DISCORD_HOSTS = new Set([
  "discord.com",
  "discordapp.com",
  "canary.discord.com",
  "ptb.discord.com",
]);

export function classifyWebhookUrl(raw: string): OutgoingWebhookProviderName | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (DISCORD_HOSTS.has(host) && /^\/api\/webhooks\/\d+\/[^/]+\/?$/.test(url.pathname)) {
    return "discord";
  }
  if (host === "hooks.slack.com" && url.pathname.startsWith("/services/")) return "slack";
  return "generic";
}

export function webhookUrlMatches(provider: OutgoingWebhookProviderName, raw: string): boolean {
  const detected = classifyWebhookUrl(raw);
  if (!detected) return false;
  if (provider === "generic") return detected === "generic";
  return detected === provider;
}

export function redactWebhookUrl(raw: string): string {
  try {
    const url = new URL(raw);
    const parts = url.pathname.split("/");
    if (parts.length > 1 && parts[parts.length - 1]) parts[parts.length - 1] = "••••";
    return `${url.origin}${parts.join("/")}`;
  } catch {
    return "••••";
  }
}

export function webhookBody(
  provider: OutgoingWebhookProviderName,
  message: { title: string; body: string },
): string {
  const body = message.body.slice(0, 4000);
  if (provider === "discord") {
    return JSON.stringify({
      username: "Orrbit",
      embeds: [{ title: message.title.slice(0, 256), description: body, color: 0x3b82f6 }],
    });
  }
  if (provider === "slack") {
    return JSON.stringify({ text: `*${message.title}*\n${body}`.slice(0, 3900) });
  }
  return JSON.stringify({ source: "orrbit", title: message.title, text: body });
}

export function updateAnnouncement(input: { version: string; notes: string }): {
  title: string;
  body: string;
} {
  const notes = input.notes.trim();
  return {
    title: `Orrbit ${input.version}`,
    body: notes || "A new Orrbit version is available.",
  };
}

export function parseUpdateManifest(raw: string): { version: string; notes: string } | null {
  try {
    const value = JSON.parse(raw) as { version?: unknown; releaseNotes?: unknown };
    if (typeof value.version !== "string" || !/^\d+\.\d+\.\d+/.test(value.version)) return null;
    const notes = typeof value.releaseNotes === "string" ? value.releaseNotes : "";
    return { version: value.version, notes };
  } catch {
    return null;
  }
}

export function memberJoinedMessage(
  displayName: string | null,
  workspaceName: string,
): {
  title: string;
  body: string;
} {
  const name =
    (displayName ?? "")
      .replace(/[\r\n]/g, " ")
      .trim()
      .slice(0, 80) || "A member";
  const workspace =
    workspaceName
      .replace(/[\r\n]/g, " ")
      .trim()
      .slice(0, 80) || "the workspace";
  return { title: "New member", body: `${name} joined ${workspace}.` };
}
