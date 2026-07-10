import { extractUrls, isSafeExternalUrl } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";

function normalizeUrl(url: string): string {
  const parsed = new URL(url);
  parsed.hash = "";
  return parsed.toString();
}

export async function indexMessageLinks(input: {
  messageId: string;
  workspaceId: string;
  channelId: string;
  content: string;
}): Promise<void> {
  const urls = extractUrls(input.content, 10);
  if (urls.length === 0) return;

  await prisma.messageLink.createMany({
    data: urls.map((url) => {
      let domain: string | null = null;
      let normalizedUrl = url;
      try {
        if (isSafeExternalUrl(url)) {
          const parsed = new URL(url);
          domain = parsed.hostname.replace(/^www\./i, "");
          normalizedUrl = normalizeUrl(url);
        }
      } catch {
        /* keep raw url */
      }
      return {
        messageId: input.messageId,
        workspaceId: input.workspaceId,
        channelId: input.channelId,
        url,
        normalizedUrl,
        domain,
      };
    }),
    skipDuplicates: true,
  });
}
