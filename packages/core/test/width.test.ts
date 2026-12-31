import { describe, expect, it } from "vitest";
import { displayWidth, padEnd, stripAnsi, wrapText } from "../src/width.ts";

describe("displayWidth", () => {
  it("counts ASCII per character", () => {
    expect(displayWidth("hello")).toBe(5);
  });

  it("counts Japanese as two cells", () => {
    expect(displayWidth("東京")).toBe(4);
  });

  it("counts a fullwidth form as two cells", () => {
    expect(displayWidth("Ａ")).toBe(2);
  });

  it("counts an emoji as two cells", () => {
    expect(displayWidth("🌧")).toBe(2);
  });

  it("ignores combining marks", () => {
    expect(displayWidth("e\u0301")).toBe(1);
  });

  it("ignores escape sequences", () => {
    expect(displayWidth("\u001b[1mbold\u001b[0m")).toBe(4);
  });

  it("ignores zero-width joiners", () => {
    expect(displayWidth("\u200d")).toBe(0);
  });

  it("counts pictographs outside the main emoji blocks as two cells", () => {
    expect(displayWidth("✅")).toBe(2);
    expect(displayWidth("⚡")).toBe(2);
    expect(displayWidth("⌚")).toBe(2);
    expect(displayWidth("⭐")).toBe(2);
  });

  it("counts an emoji with a variation selector as two cells", () => {
    expect(displayWidth("❤️")).toBe(2);
    expect(displayWidth("1️⃣")).toBe(2);
  });

  it("counts a joined or flagged emoji as one two-cell glyph", () => {
    expect(displayWidth("👨‍👩‍👧‍👦")).toBe(2);
    expect(displayWidth("🇯🇵")).toBe(2);
    expect(displayWidth("🏳️‍🌈")).toBe(2);
  });

  it("measures decomposed Hangul like the precomposed syllable", () => {
    expect(displayWidth("\u1112\u1161\u11ab")).toBe(displayWidth("한"));
    expect(displayWidth("\u1112\u1161\u11ab")).toBe(2);
  });

  it("measures a non-emoji joined sequence as one grapheme", () => {
    expect(displayWidth("क्\u200dष")).toBe(1);
  });
});

describe("stripAnsi", () => {
  it("removes SGR sequences", () => {
    expect(stripAnsi("\u001b[31mred\u001b[0m")).toBe("red");
  });
});

describe("padEnd", () => {
  it("pads by cells, not code units", () => {
    expect(padEnd("東京", 6)).toBe("東京  ");
  });

  it("does not truncate", () => {
    expect(padEnd("東京", 1)).toBe("東京");
  });
});

describe("wrapText", () => {
  it("breaks at spaces", () => {
    expect(wrapText("the quick brown fox", 10)).toEqual(["the quick", "brown fox"]);
  });

  it("keeps a word that ends exactly on the width on the full line", () => {
    // `aa bb` is exactly five cells; the following space must not make the
    // wrapper re-break at the earlier separator and orphan `aa`.
    expect(wrapText("aa bb cc dd", 5)).toEqual(["aa bb", "cc dd"]);
    expect(wrapText("one two three", 7)).toEqual(["one two", "three"]);
    expect(wrapText("jumps over the lazy", 10)).toEqual(["jumps over", "the lazy"]);
  });

  it("fills exact-width lines in the grapheme path too", () => {
    // A wide character forces the segmenter path for the whole paragraph,
    // which shares the separator-overflow rule with the ASCII fast path.
    expect(wrapText("aa bb cc あ", 5)).toEqual(["aa bb", "cc あ"]);
  });

  it("hard-breaks a word longer than the width", () => {
    expect(wrapText("abcdefghij", 4)).toEqual(["abcd", "efgh", "ij"]);
  });

  it("keeps existing newlines", () => {
    expect(wrapText("a\nb", 10)).toEqual(["a", "b"]);
  });

  it("wraps Japanese without spaces by cells", () => {
    const lines = wrapText("東京は日本の首都です", 6);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(displayWidth(line)).toBeLessThanOrEqual(6);
  });

  it("never counts a wide character as one cell", () => {
    for (const line of wrapText("日本語のテキストを折り返す", 7)) {
      expect(displayWidth(line)).toBeLessThanOrEqual(7);
    }
  });

  it("returns the text unwrapped for a non-positive width", () => {
    expect(wrapText("a b", 0)).toEqual(["a b"]);
  });
});
