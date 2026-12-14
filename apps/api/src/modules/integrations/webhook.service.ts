import { WORKSPACE_PERMISSIONS } from "@orrbit/shared";
import type { OutgoingWebhookProvider } from "@prisma/client";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors.js";
import { requireWorkspacePermission } from "../../lib/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { pinnedHttpRequest, resolvePublicAddresses } from "../links/ssrf-guard.js";
import { recordAuditEvent } from "../settings/audit.service.js";
import {
  type CreateOutgoingWebhookInput,
  memberJoinedMessage,
  type OutgoingWebhookEventName,
  type OutgoingWebhookProviderName,
  parseUpdateManifest,
  redactWebhookUrl,
  type UpdateOutgoingWebhookInput,
  updateAnnouncement,
  webhookBody,
  webhookUrlMatches,
} from "./webhook-payload.js";

const MAX_WEBHOOKS = 10;
const DEFAULT_FEED = "https://vmi3475237.contaboserver.net/desktop-updates/stable/manifest.json";

export type OutgoingWebhookDTO = {
  id: string;
  provider: OutgoingWebhookProviderName;
  name: string;
  urlPreview: string;
  events: OutgoingWebhookEventName[];
  enabled: boolean;
  lastAnnouncedVersion: string | null;
};

type StoredWebhook = {
  id: string;
  provider: OutgoingWebhookProvider;
  name: string;
  url: string;
  events: string[];
  enabled: boolean;
  lastAnnouncedVersion: string | null;
};

function toDTO(row: StoredWebhook): OutgoingWebhookDTO {
  return {
    id: row.id,
    provider: row.provider,
    name: row.name,
    urlPreview: redactWebhookUrl(row.url),
    events: row.events.filter(
      (event): event is OutgoingWebhookEventName =>
        event === "update.published" || event === "member.joined",
    ),
    enabled: row.enabled,
    lastAnnouncedVersion: row.lastAnnouncedVersion,
  };
}

function assertAddress(provider: OutgoingWebhookProviderName, url: string): void {
  if (!webhookUrlMatches(provider, url)) {
    throw new BadRequestError(
      provider === "discord"
        ? "Use an https://discord.com/api/webhooks/… address."
        : provider === "slack"
          ? "Use an https://hooks.slack.com/services/… address."
          : "Use an https address that is not a Discord or Slack webhook.",
    );
  }
}

async function assertPublicAddress(url: string): Promise<void> {
  await resolvePublicAddresses(new URL(url).hostname);
}

async function postWebhook(
  provider: OutgoingWebhookProviderName,
  url: string,
  message: { title: string; body: string },
): Promise<boolean> {
  try {
    const target = new URL(url);
    const body = webhookBody(provider, message);
    const response = await pinnedHttpRequest(target, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Orrbit",
      },
      body,
      timeoutMs: 8_000,
      maxBodyBytes: 65_536,
    });
    return response.status >= 200 && response.status < 300;
  } catch {
    return false;
  }
}

async function loadManifest(): Promise<{ version: string; notes: string } | null> {
  const feed = process.env.ORRBIT_DESKTOP_UPDATE_FEED || DEFAULT_FEED;
  try {
    const url = new URL(feed);
    if (url.protocol !== "https:") return null;
    const response = await pinnedHttpRequest(url, {
      method: "GET",
      timeoutMs: 8_000,
      maxBodyBytes: 1_000_000,
    });
    if (response.status < 200 || response.status >= 300) return null;
    return parseUpdateManifest(response.body.toString("utf8"));
  } catch {
    return null;
  }
}

export async function listOutgoingWebhooks(
  actorId: string,
  workspaceId: string,
): Promise<OutgoingWebhookDTO[]> {
  await requireWorkspacePermission(actorId, workspaceId, WORKSPACE_PERMISSIONS.MANAGE_WORKSPACE);
  const rows = await prisma.workspaceOutgoingWebhook.findMany({
    where: { workspaceId },
    orderBy: { createdAt: "asc" },
  });
  return rows.map(toDTO);
}

export async function createOutgoingWebhook(
  actorId: string,
  workspaceId: string,
  input: CreateOutgoingWebhookInput,
): Promise<OutgoingWebhookDTO> {
  await requireWorkspacePermission(actorId, workspaceId, WORKSPACE_PERMISSIONS.MANAGE_WORKSPACE);
  assertAddress(input.provider, input.url);
  await assertPublicAddress(input.url);
  const count = await prisma.workspaceOutgoingWebhook.count({ where: { workspaceId } });
  if (count >= MAX_WEBHOOKS) throw new ConflictError("This workspace already has 10 webhooks.");
  const row = await prisma.workspaceOutgoingWebhook.create({
    data: {
      workspaceId,
      provider: input.provider,
      name: input.name,
      url: input.url,
      events: input.events,
      enabled: input.enabled ?? true,
    },
  });
  await recordAuditEvent({
    actorId,
    workspaceId,
    action: "webhook.created",
    targetType: "outgoing_webhook",
    targetId: row.id,
    metadata: { provider: row.provider, name: row.name },
  });
  return toDTO(row);
}

export async function updateOutgoingWebhook(
  actorId: string,
  workspaceId: string,
  webhookId: string,
  input: UpdateOutgoingWebhookInput,
): Promise<OutgoingWebhookDTO> {
  await requireWorkspacePermission(actorId, workspaceId, WORKSPACE_PERMISSIONS.MANAGE_WORKSPACE);
  const existing = await prisma.workspaceOutgoingWebhook.findFirst({
    where: { id: webhookId, workspaceId },
  });
  if (!existing) throw new NotFoundError("Webhook not found");
  if (input.url) {
    assertAddress(existing.provider, input.url);
    await assertPublicAddress(input.url);
  }
  const row = await prisma.workspaceOutgoingWebhook.update({
    where: { id: existing.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.url !== undefined ? { url: input.url } : {}),
      ...(input.events !== undefined ? { events: input.events } : {}),
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    },
  });
  await recordAuditEvent({
    actorId,
    workspaceId,
    action: "webhook.updated",
    targetType: "outgoing_webhook",
    targetId: row.id,
    metadata: { name: row.name },
  });
  return toDTO(row);
}

export async function deleteOutgoingWebhook(
  actorId: string,
  workspaceId: string,
  webhookId: string,
): Promise<void> {
  await requireWorkspacePermission(actorId, workspaceId, WORKSPACE_PERMISSIONS.MANAGE_WORKSPACE);
  const existing = await prisma.workspaceOutgoingWebhook.findFirst({
    where: { id: webhookId, workspaceId },
  });
  if (!existing) throw new NotFoundError("Webhook not found");
  await prisma.workspaceOutgoingWebhook.delete({ where: { id: existing.id } });
  await recordAuditEvent({
    actorId,
    workspaceId,
    action: "webhook.deleted",
    targetType: "outgoing_webhook",
    targetId: existing.id,
    metadata: { name: existing.name },
  });
}

export async function testOutgoingWebhook(
  actorId: string,
  workspaceId: string,
  webhookId: string,
): Promise<{ ok: boolean; message: string }> {
  await requireWorkspacePermission(actorId, workspaceId, WORKSPACE_PERMISSIONS.MANAGE_WORKSPACE);
  const existing = await prisma.workspaceOutgoingWebhook.findFirst({
    where: { id: webhookId, workspaceId },
  });
  if (!existing) throw new NotFoundError("Webhook not found");
  const ok = await postWebhook(existing.provider, existing.url, {
    title: "Orrbit",
    body: "This channel is connected. Update notes and new members will show up here.",
  });
  return {
    ok,
    message: ok ? "Test message sent." : "The webhook did not accept the message.",
  };
}

export async function announceOutgoingWebhook(
  actorId: string,
  workspaceId: string,
  webhookId: string,
): Promise<{ ok: boolean; message: string }> {
  await requireWorkspacePermission(actorId, workspaceId, WORKSPACE_PERMISSIONS.MANAGE_WORKSPACE);
  const existing = await prisma.workspaceOutgoingWebhook.findFirst({
    where: { id: webhookId, workspaceId },
  });
  if (!existing) throw new NotFoundError("Webhook not found");
  if (!existing.events.includes("update.published")) {
    throw new BadRequestError("This webhook is not set to receive updates.");
  }
  const manifest = await loadManifest();
  if (!manifest) throw new BadRequestError("The update feed is unavailable.");
  const ok = await postWebhook(existing.provider, existing.url, updateAnnouncement(manifest));
  if (ok) {
    await prisma.workspaceOutgoingWebhook.update({
      where: { id: existing.id },
      data: { lastAnnouncedVersion: manifest.version },
    });
  }
  return {
    ok,
    message: ok ? `Posted Orrbit ${manifest.version}.` : "The webhook did not accept the message.",
  };
}

export function notifyMemberJoined(workspaceId: string, displayName: string | null): void {
  void deliverMemberJoined(workspaceId, displayName).catch(() => undefined);
}

async function deliverMemberJoined(workspaceId: string, displayName: string | null): Promise<void> {
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { name: true },
  });
  if (!workspace) return;
  const hooks = await prisma.workspaceOutgoingWebhook.findMany({
    where: { workspaceId, enabled: true, events: { has: "member.joined" } },
  });
  const message = memberJoinedMessage(displayName, workspace.name);
  for (const hook of hooks) {
    await postWebhook(hook.provider, hook.url, message);
  }
}

/** ponytail: polls the public desktop feed every half hour. Upgrade path is a publish hook in the release script. */
export async function announcePublishedUpdates(): Promise<void> {
  const manifest = await loadManifest();
  if (!manifest) return;
  const hooks = await prisma.workspaceOutgoingWebhook.findMany({
    where: {
      enabled: true,
      events: { has: "update.published" },
      OR: [{ lastAnnouncedVersion: null }, { lastAnnouncedVersion: { not: manifest.version } }],
    },
  });
  const message = updateAnnouncement(manifest);
  for (const hook of hooks) {
    const claimed = await prisma.workspaceOutgoingWebhook.updateMany({
      where: {
        id: hook.id,
        OR: [{ lastAnnouncedVersion: null }, { lastAnnouncedVersion: { not: manifest.version } }],
      },
      data: { lastAnnouncedVersion: manifest.version },
    });
    if (claimed.count !== 1) continue;
    const ok = await postWebhook(hook.provider, hook.url, message);
    if (!ok) {
      await prisma.workspaceOutgoingWebhook.updateMany({
        where: { id: hook.id, lastAnnouncedVersion: manifest.version },
        data: { lastAnnouncedVersion: hook.lastAnnouncedVersion },
      });
    }
  }
}
