import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { MediaAttachmentDTO } from "@orrbit/shared";

/** Local copy of resolve logic so we do not import the api client in node:test. */
function resolveDownloadVariant(
  attachment: Pick<MediaAttachmentDTO, "urls">,
  kind: "optimized" | "original",
) {
  if (kind === "original") {
    if (!attachment.urls.original) return null;
    return "original" as const;
  }
  if (attachment.urls.primary) return "primary" as const;
  if (attachment.urls.preview) return "preview" as const;
  if (attachment.urls.fullscreen) return "fullscreen" as const;
  if (attachment.urls.original) return "original" as const;
  return null;
}

describe("download media variants", () => {
  test("optimized prefers primary then preview", () => {
    assert.equal(
      resolveDownloadVariant({ urls: { primary: "/p", preview: "/v" } }, "optimized"),
      "primary",
    );
    assert.equal(resolveDownloadVariant({ urls: { preview: "/v" } }, "optimized"), "preview");
  });

  test("original only when original url exists", () => {
    assert.equal(resolveDownloadVariant({ urls: { primary: "/p" } }, "original"), null);
    assert.equal(resolveDownloadVariant({ urls: { original: "/o" } }, "original"), "original");
  });
});
