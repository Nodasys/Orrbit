import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  classifyWebhookUrl,
  memberJoinedMessage,
  parseUpdateManifest,
  redactWebhookUrl,
  updateAnnouncement,
  webhookBody,
  webhookUrlMatches,
} from "./webhook-payload.js";

describe("outgoing webhook addresses", () => {
  it("accepts Discord and Slack webhook addresses and hides the secret", () => {
    const discord = "https://discord.com/api/webhooks/123456789012345678/secret-token";
    assert.equal(classifyWebhookUrl(discord), "discord");
    assert.equal(webhookUrlMatches("discord", discord), true);
    assert.equal(webhookUrlMatches("slack", discord), false);
    assert.equal(webhookUrlMatches("generic", discord), false);
    assert.equal(
      redactWebhookUrl(discord),
      "https://discord.com/api/webhooks/123456789012345678/••••",
    );
    assert.equal(classifyWebhookUrl("https://hooks.slack.com/services/T00/B00/secret"), "slack");
    assert.equal(classifyWebhookUrl("http://discord.com/api/webhooks/1/token"), null);
    assert.equal(classifyWebhookUrl("https://example.com/hooks/notify"), "generic");
  });

  it("builds a Discord update note and a member message", () => {
    const update = updateAnnouncement({
      version: "0.3.3",
      notes: "Fixes the taskbar icon.",
    });
    assert.equal(update.title, "Orrbit 0.3.3");
    assert.match(webhookBody("discord", update), /Fixes the taskbar icon/);
    assert.match(webhookBody("slack", update), /Orrbit 0\.3\.3/);
    assert.deepEqual(JSON.parse(webhookBody("generic", update)).source, "orrbit");
    assert.equal(memberJoinedMessage("Ada\nLovelace", "Orbit").body, "Ada Lovelace joined Orbit.");
    assert.deepEqual(parseUpdateManifest('{"version":"0.3.3","releaseNotes":"News"}'), {
      version: "0.3.3",
      notes: "News",
    });
    assert.equal(parseUpdateManifest('{"version":"latest"}'), null);
  });
});
