import { z } from "zod";

function cleanUrlInput(value: string): string {
  return value.trim().replace(/[),.!?;:]+$/, "");
}

function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export const linkPreviewBodySchema = z.object({
  url: z
    .string()
    .trim()
    .min(1, "URL is required")
    .max(2000)
    .transform(cleanUrlInput)
    .refine(isValidHttpUrl, { message: "Invalid URL" }),
});

export type LinkPreviewBodyInput = z.infer<typeof linkPreviewBodySchema>;
