import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { hasMarkdown, parseInlineMarkdown, parseMarkdown, stripMarkdown } from "./markdown.js";

const text = (value: string) => ({ type: "text", value });

describe("markdown", () => {
  test("reads the basic styles", () => {
    assert.deepEqual(parseInlineMarkdown("**a** *b* _c_ __d__ ~~e~~ `f` ||g||"), [
      { type: "bold", children: [text("a")] },
      text(" "),
      { type: "italic", children: [text("b")] },
      text(" "),
      { type: "italic", children: [text("c")] },
      text(" "),
      { type: "underline", children: [text("d")] },
      text(" "),
      { type: "strike", children: [text("e")] },
      text(" "),
      { type: "code", value: "f" },
      text(" "),
      { type: "spoiler", children: [text("g")] },
    ]);
  });

  test("nests styles", () => {
    assert.deepEqual(parseInlineMarkdown("**bold _and italic_**"), [
      {
        type: "bold",
        children: [text("bold "), { type: "italic", children: [text("and italic")] }],
      },
    ]);
  });

  test("leaves everyday text alone", () => {
    for (const plain of [
      "2 * 3 * 4",
      "snake_case_name and my_var",
      "a lone * star",
      "**not closed",
      "price: 5$ ~ 6$",
      "** spaced **",
      "",
    ]) {
      assert.deepEqual(parseInlineMarkdown(plain), plain ? [text(plain)] : [], plain);
      assert.equal(hasMarkdown(plain), false, plain);
    }
  });

  test("keeps addresses whole", () => {
    assert.deepEqual(parseInlineMarkdown("see https://example.com/a_b_c*d and _x_"), [
      text("see https://example.com/a_b_c*d and "),
      { type: "italic", children: [text("x")] },
    ]);
    assert.deepEqual(parseInlineMarkdown("**https://example.com/a**"), [
      { type: "bold", children: [text("https://example.com/a")] },
    ]);
  });

  test("code is literal and escapes work", () => {
    assert.deepEqual(parseInlineMarkdown("`**no**` \\*yes\\*"), [
      { type: "code", value: "**no**" },
      text(" *yes*"),
    ]);
  });

  test("reads code blocks and quotes", () => {
    assert.deepEqual(
      parseMarkdown("hi\n```ts\nconst a = 1;\n**b**\n```\n> quoted *x*\n> more\nend"),
      [
        { type: "paragraph", children: [text("hi")] },
        { type: "codeBlock", language: "ts", value: "const a = 1;\n**b**" },
        {
          type: "quote",
          children: [text("quoted "), { type: "italic", children: [text("x")] }, text("\nmore")],
        },
        { type: "paragraph", children: [text("end")] },
      ],
    );
    assert.deepEqual(parseMarkdown("```one line```"), [
      { type: "codeBlock", language: null, value: "one line" },
    ]);
    assert.deepEqual(parseMarkdown("```\nnot closed"), [
      { type: "paragraph", children: [text("```\nnot closed")] },
    ]);
  });

  test("reads lists", () => {
    assert.deepEqual(parseMarkdown("todo:\n- one\n- **two**\n3. three\n4) four\nafter"), [
      { type: "paragraph", children: [text("todo:")] },
      {
        type: "list",
        ordered: false,
        start: 1,
        items: [[text("one")], [{ type: "bold", children: [text("two")] }]],
      },
      { type: "list", ordered: true, start: 3, items: [[text("three")], [text("four")]] },
      { type: "paragraph", children: [text("after")] },
    ]);
    assert.deepEqual(parseMarkdown("-not a list\n2024. was a year"), [
      { type: "paragraph", children: [text("-not a list")] },
      { type: "list", ordered: true, start: 2024, items: [[text("was a year")]] },
    ]);
  });

  test("strips markers for previews", () => {
    assert.equal(stripMarkdown("**Hi** _there_, `x` ||secret||"), "Hi there, x [spoiler]");
    assert.equal(stripMarkdown("> quote\n```\ncode\n```"), "quote\ncode");
  });

  test("stays fast on hostile input", () => {
    const started = performance.now();
    parseMarkdown("*a _b ~~c **d ||e `".repeat(400));
    parseMarkdown("*".repeat(4000));
    assert.ok(performance.now() - started < 500);
  });
});
