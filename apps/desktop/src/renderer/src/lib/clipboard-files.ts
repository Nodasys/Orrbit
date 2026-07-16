/**
 * Extract staged files from a paste event without trusting MIME types blindly.
 * Never uploads — only returns File objects for the attachment tray.
 */

function safeFilename(base: string, ext: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return `${base}-${stamp}.${ext}`;
}

function extFromMime(mime: string): string {
  if (mime.includes("png")) return "png";
  if (mime.includes("webp")) return "webp";
  if (mime.includes("gif")) return "gif";
  if (mime.includes("jpeg") || mime.includes("jpg")) return "jpg";
  return "bin";
}

export interface ClipboardPasteResult {
  files: File[];
  text: string | null;
}

export function filesFromClipboard(event: ClipboardEvent): ClipboardPasteResult {
  const dt = event.clipboardData;
  if (!dt) return { files: [], text: null };

  const files: File[] = [];
  const seen = new Set<string>();

  // Prefer FileList from OS / apps that expose files.
  for (const file of Array.from(dt.files ?? [])) {
    const key = `${file.name}:${file.size}:${file.type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    files.push(file);
  }

  // Image items without a FileList entry (e.g. screenshots).
  for (const item of Array.from(dt.items ?? [])) {
    if (item.kind !== "file") continue;
    const file = item.getAsFile();
    if (!file) continue;
    const key = `${file.name}:${file.size}:${file.type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (file.type.startsWith("image/") && (!file.name || file.name === "image.png")) {
      files.push(
        new File([file], safeFilename("screenshot", extFromMime(file.type || "image/png")), {
          type: file.type || "image/png",
        }),
      );
    } else {
      files.push(file);
    }
  }

  // Plain text only — do not parse HTML into the composer as markup.
  let text: string | null = null;
  const plain = dt.getData("text/plain");
  if (plain && files.length === 0) {
    text = plain;
  } else if (plain && files.length > 0) {
    // Keep caption context when both text and image are present.
    text = plain;
  }

  return { files, text };
}

export function shouldHandlePasteAsFiles(result: ClipboardPasteResult): boolean {
  return result.files.length > 0;
}
