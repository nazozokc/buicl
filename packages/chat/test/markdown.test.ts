import { createPainter } from "@buicl/core";
import { describe, expect, it } from "vitest";
import { renderMarkdown } from "../src/markdown.ts";

const plain = (text: string, width = 80): string => renderMarkdown(text, { width });
const styled = (text: string, width = 80): string =>
  renderMarkdown(text, { width, painter: createPainter(true) });

describe("renderMarkdown blocks", () => {
  it("renders a plain paragraph", () => {
    expect(plain("hello")).toBe("hello");
  });

  it("wraps long paragraphs at spaces", () => {
    expect(plain("the quick brown fox", 10)).toBe("the quick\nbrown fox");
  });

  it("wraps CJK text without spaces by width", () => {
    const out = plain("あいうえおかきくけこ", 6);
    const lines = out.split("\n");
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      // Each CJK glyph is two cells; six cells fit three glyphs.
      expect([...line].length).toBeLessThanOrEqual(3);
    }
  });

  it("renders headings without hashes", () => {
    expect(plain("# Title")).toBe("Title");
    expect(styled("# Title")).toContain("\u001b[1m");
  });

  it("renders unordered and ordered lists", () => {
    expect(plain("- a\n- b")).toBe("• a\n• b");
    expect(plain("1. first\n2. second")).toBe("1. first\n2. second");
  });

  it("renders nested list indentation", () => {
    expect(plain("- parent\n  - child")).toBe("• parent\n  • child");
  });

  it("renders fenced code with a bar and language label", () => {
    expect(plain("```ts\nconst x = 1;\n```")).toBe("ts\n│ const x = 1;");
  });

  it("renders block quotes with a bar", () => {
    expect(plain("> quoted")).toBe("│ quoted");
  });

  it("renders a horizontal rule", () => {
    expect(plain("---", 10)).toBe("─".repeat(10));
  });

  it("separates blocks with a blank line", () => {
    expect(plain("# H\n\npara")).toBe("H\n\npara");
  });
});

describe("renderMarkdown inline", () => {
  it("removes bold markers and styles the span", () => {
    expect(plain("**bold**")).toBe("bold");
    expect(styled("**bold**")).toBe("\u001b[1mbold\u001b[0m");
  });

  it("renders italic spans", () => {
    expect(plain("*em*")).toBe("em");
    expect(styled("*em*")).toContain("\u001b[3m");
  });

  it("renders inline code", () => {
    expect(plain("use `x` here")).toBe("use x here");
    expect(styled("use `x` here")).toContain("\u001b[36m");
  });

  it("renders links with a dim url", () => {
    expect(plain("[site](https://x.dev)")).toBe("site (https://x.dev)");
  });

  it("keeps bold wrapping across a long span", () => {
    const out = plain(`**${"word ".repeat(20)}**`, 20);
    for (const line of out.split("\n")) {
      expect(line.length).toBeLessThanOrEqual(20);
    }
  });

  it("does not treat an unmatched star as emphasis", () => {
    expect(plain("5 * 3 = 15")).toBe("5 * 3 = 15");
  });
});
