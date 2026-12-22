/**
 * The small Markdown dialect of chat messages:
 * **bold**, *italic* or _italic_, __underline__, ~~strike~~, `code`, ```code blocks```,
 * > quotes and ||spoilers||. Anything else stays plain text, and so does any marker that is not
 * closed, so a lone "*" or a snake_case_name is never mangled. Links are left whole: the
 * characters inside an address are never read as markers.
 */

export type MarkdownInline =
  | { type: "text"; value: string }
  | { type: "code"; value: string }
  | { type: "bold" | "italic" | "underline" | "strike" | "spoiler"; children: MarkdownInline[] };

export type MarkdownBlock =
  | { type: "paragraph"; children: MarkdownInline[] }
  | { type: "quote"; children: MarkdownInline[] }
  | { type: "list"; ordered: boolean; start: number; items: MarkdownInline[][] }
  | { type: "codeBlock"; language: string | null; value: string };

type Wrapper = "bold" | "italic" | "underline" | "strike" | "spoiler";

/** Longest markers first, so "**" is tried before "*". */
const MARKERS: Array<{ marker: string; type: Wrapper }> = [
  { marker: "||", type: "spoiler" },
  { marker: "**", type: "bold" },
  { marker: "__", type: "underline" },
  { marker: "~~", type: "strike" },
  { marker: "*", type: "italic" },
  { marker: "_", type: "italic" },
];

const ESCAPABLE = new Set(["*", "_", "~", "`", "|", "\\", ">"]);
const URL_PATTERN = /https?:\/\/[^\s<>"')\]]+/g;
const MAX_DEPTH = 8;

function isSpace(char: string | undefined): boolean {
  return char === undefined || /\s/.test(char);
}

function isWordChar(char: string | undefined): boolean {
  return char !== undefined && /[\p{L}\p{N}]/u.test(char);
}

/** Start index → length of every address, without trailing punctuation or markers. */
function urlSpans(text: string): Map<number, number> {
  const spans = new Map<number, number>();
  for (const match of text.matchAll(URL_PATTERN)) {
    const length = match[0].replace(/[),.!?;:*_~|]+$/, "").length;
    if (length > "https://".length) spans.set(match.index ?? 0, length);
  }
  return spans;
}

function findClosing(
  text: string,
  from: number,
  marker: string,
  urls: Map<number, number>,
): number {
  let index = from;
  while (index < text.length) {
    const url = urls.get(index) ?? 0;
    if (url > 0) {
      index += url;
      continue;
    }
    if (text[index] === "\\" && ESCAPABLE.has(text[index + 1] ?? "")) {
      index += 2;
      continue;
    }
    if (text[index] === "`") {
      const end = text.indexOf("`", index + 1);
      if (end > index + 1) {
        index = end + 1;
        continue;
      }
    }
    if (text.startsWith(marker, index) && !isSpace(text[index - 1])) {
      const single = marker.length === 1;
      const doubled = single && (text[index + 1] === marker || text[index - 1] === marker);
      const glued = marker === "_" && isWordChar(text[index + 1]);
      if (!doubled && !glued) return index;
    }
    index += 1;
  }
  return -1;
}

function pushText(nodes: MarkdownInline[], value: string): void {
  if (!value) return;
  const last = nodes.at(-1);
  if (last?.type === "text") last.value += value;
  else nodes.push({ type: "text", value });
}

export function parseInlineMarkdown(text: string, depth = 0): MarkdownInline[] {
  const nodes: MarkdownInline[] = [];
  const urls = urlSpans(text);
  // Where the search for each marker's end last failed: no end exists past there either, so a
  // message full of unclosed markers stays linear instead of rescanning to the end every time.
  const noClosingFrom = new Map<string, number>();
  let index = 0;
  while (index < text.length) {
    const char = text[index] ?? "";

    const url = urls.get(index) ?? 0;
    if (url > 0) {
      pushText(nodes, text.slice(index, index + url));
      index += url;
      continue;
    }

    if (char === "\\" && ESCAPABLE.has(text[index + 1] ?? "")) {
      pushText(nodes, text[index + 1] ?? "");
      index += 2;
      continue;
    }

    if (char === "`") {
      const end = text.indexOf("`", index + 1);
      if (end > index + 1) {
        nodes.push({ type: "code", value: text.slice(index + 1, end) });
        index = end + 1;
        continue;
      }
    }

    let matched = false;
    if (depth < MAX_DEPTH) {
      for (const { marker, type } of MARKERS) {
        if (!text.startsWith(marker, index)) continue;
        const contentStart = index + marker.length;
        if (isSpace(text[contentStart])) continue;
        if (marker.length === 1 && text[contentStart] === marker) continue;
        if (marker === "_" && isWordChar(text[index - 1])) continue;
        if (contentStart >= (noClosingFrom.get(marker) ?? Number.POSITIVE_INFINITY)) continue;
        const end = findClosing(text, contentStart, marker, urls);
        if (end === -1) noClosingFrom.set(marker, contentStart);
        if (end <= contentStart) continue;
        nodes.push({
          type,
          children: parseInlineMarkdown(text.slice(contentStart, end), depth + 1),
        });
        index = end + marker.length;
        matched = true;
        break;
      }
    }
    if (matched) continue;

    pushText(nodes, char);
    index += 1;
  }
  return nodes;
}

const FENCE = /^```([\w+-]{0,20})[ \t]*$/;

export function parseMarkdown(text: string): MarkdownBlock[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let paragraph: string[] = [];
  let quote: string[] = [];
  let list: { ordered: boolean; start: number; items: string[] } | null = null;

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    blocks.push({ type: "paragraph", children: parseInlineMarkdown(paragraph.join("\n")) });
    paragraph = [];
  };
  const flushQuote = () => {
    if (quote.length === 0) return;
    blocks.push({ type: "quote", children: parseInlineMarkdown(quote.join("\n")) });
    quote = [];
  };
  const flushList = () => {
    if (!list) return;
    blocks.push({
      type: "list",
      ordered: list.ordered,
      start: list.start,
      items: list.items.map((item) => parseInlineMarkdown(item)),
    });
    list = null;
  };
  const flushAll = () => {
    flushParagraph();
    flushQuote();
    flushList();
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";

    const fence = FENCE.exec(line.trim());
    if (fence) {
      const close = lines.findIndex((candidate, at) => at > index && candidate.trim() === "```");
      if (close !== -1) {
        flushAll();
        blocks.push({
          type: "codeBlock",
          language: fence[1] || null,
          value: lines.slice(index + 1, close).join("\n"),
        });
        index = close;
        continue;
      }
    }

    // A one-line block: ```code```
    const inlineFence = /^```([\s\S]+?)```$/.exec(line.trim());
    if (inlineFence) {
      flushAll();
      blocks.push({ type: "codeBlock", language: null, value: inlineFence[1] ?? "" });
      continue;
    }

    const quoted = /^>\s?(.*)$/.exec(line);
    if (quoted && !line.startsWith(">>")) {
      flushParagraph();
      flushList();
      quote.push(quoted[1] ?? "");
      continue;
    }

    const bullet = /^[-*•]\s+(\S.*)$/.exec(line);
    const numbered = /^(\d{1,9})[.)]\s+(\S.*)$/.exec(line);
    if (bullet || numbered) {
      const ordered = Boolean(numbered);
      flushParagraph();
      flushQuote();
      if (list && list.ordered !== ordered) flushList();
      if (!list) list = { ordered, start: numbered ? Number(numbered[1]) : 1, items: [] };
      list.items.push((numbered ? numbered[2] : bullet?.[1]) ?? "");
      continue;
    }

    flushQuote();
    flushList();
    paragraph.push(line);
  }
  flushAll();
  return blocks;
}

/** True when the text uses any formatting, so plain messages can skip the renderer. */
export function hasMarkdown(text: string): boolean {
  const blocks = parseMarkdown(text);
  return blocks.some(
    (block) => block.type !== "paragraph" || block.children.some((child) => child.type !== "text"),
  );
}

function inlineToPlain(nodes: MarkdownInline[], spoiler: string): string {
  return nodes
    .map((node) => {
      if (node.type === "text" || node.type === "code") return node.value;
      if (node.type === "spoiler") return spoiler;
      return inlineToPlain(node.children, spoiler);
    })
    .join("");
}

/** The text a reader sees, without markers: for previews, notifications and replies. */
export function stripMarkdown(text: string, spoiler = "[spoiler]"): string {
  return parseMarkdown(text)
    .map((block) => {
      if (block.type === "codeBlock") return block.value;
      if (block.type === "list") {
        return block.items.map((item) => inlineToPlain(item, spoiler)).join("\n");
      }
      return inlineToPlain(block.children, spoiler);
    })
    .join("\n");
}
